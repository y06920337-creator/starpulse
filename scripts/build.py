#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""星速榜 · StarPulse 数据采集与周增榜生成。

每天做三件事：
1. 用 GitHub Search API 抓取「近一年新建 + star >= 配置门槛」的仓库快照；
2. 与 7 天前的快照对比，计算每个仓库的 7 天 star 净增；
3. 生成 docs/data/leaderboard.json，供静态网页直接读取。

只用 Python 标准库，GitHub Actions 里不需要安装依赖。
"""
from __future__ import annotations

import gzip
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parent.parent
CONFIG_PATH = ROOT / "config.json"
SNAPSHOT_DIR = ROOT / "data" / "snapshots"
LEADERBOARD_PATH = ROOT / "docs" / "data" / "leaderboard.json"

SEARCH_URL = "https://api.github.com/search/repositories"
USER_AGENT = "starpulse-collector/1.0"
SEARCH_RESULT_CAP = 1000
MAX_PAGES = SEARCH_RESULT_CAP // 100


class GitHubError(RuntimeError):
    """GitHub 请求失败。"""


def log(message: str) -> None:
    print(message, flush=True)


def load_config(path: Path = CONFIG_PATH) -> dict[str, Any]:
    config = json.loads(path.read_text(encoding="utf-8"))
    if config.get("min_stars_tracked", 0) > config.get("min_stars_visible", 0):
        raise ValueError("min_stars_tracked 不能大于 min_stars_visible")
    return config


class GitHubClient:
    """GitHub Search API 客户端，负责限速与 retry。"""

    def __init__(self, token: str | None) -> None:
        self.token = token
        self._last_search = 0.0
        # 带 token 时 Search API 限制为 30 次/分钟；匿名只有 10 次/分钟。
        self._search_interval = 2.1 if token else 6.2
        self.search_requests = 0
        self.pages_fetched = 0

    def _headers(self) -> dict[str, str]:
        headers = {
            "Accept": "application/vnd.github+json",
            "User-Agent": USER_AGENT,
            "X-GitHub-Api-Version": "2022-11-28",
        }
        if self.token:
            headers["Authorization"] = f"Bearer {self.token}"
        return headers

    def search(self, query: str, page: int = 1, per_page: int = 100) -> dict[str, Any]:
        params = urllib.parse.urlencode(
            {
                "q": query,
                "per_page": per_page,
                "page": page,
                "sort": "stars",
                "order": "desc",
            }
        )
        url = f"{SEARCH_URL}?{params}"

        for attempt in range(1, 8):
            wait = self._search_interval - (time.time() - self._last_search)
            if wait > 0:
                time.sleep(wait)
            self._last_search = time.time()

            request = urllib.request.Request(url, headers=self._headers())
            try:
                with urllib.request.urlopen(request, timeout=40) as response:
                    data = json.load(response)
                self.search_requests += 1
                self.pages_fetched += 1
                if data.get("incomplete_results"):
                    log(f"[warn] GitHub 返回了不完整结果（第 {page} 页）")
                return data
            except urllib.error.HTTPError as exc:
                body = ""
                try:
                    body = exc.read().decode("utf-8", errors="replace")[:500]
                except Exception:
                    pass
                if exc.code == 401:
                    raise GitHubError(
                        "GitHub 认证失败：请检查 GITHUB_TOKEN 是否有效。"
                    ) from exc

                rate_limited = exc.code in (403, 429)
                if rate_limited:
                    remaining = exc.headers.get("X-RateLimit-Remaining")
                    reset = exc.headers.get("X-RateLimit-Reset")
                    retry_after = exc.headers.get("Retry-After")
                    is_secondary = "secondary rate limit" in body.lower()

                    wait_s = 60
                    if remaining == "0" and reset:
                        wait_s = max(0, int(reset) - int(time.time())) + 3
                    elif retry_after:
                        wait_s = int(retry_after) + 3
                    elif is_secondary:
                        wait_s = 30 * attempt

                    if wait_s > 1800:
                        raise GitHubError(
                            f"GitHub 限流，预计需等待 {wait_s} 秒，超过本次运行上限。"
                        ) from exc
                    if attempt < 7:
                        log(
                            f"[warn] 触发 GitHub 限流（HTTP {exc.code}），"
                            f"{wait_s} 秒后重试（第 {attempt} 次）"
                        )
                        time.sleep(wait_s)
                        continue
                    raise GitHubError(
                        f"GitHub 搜索请求被限流（HTTP {exc.code}）：{body}"
                    ) from exc

                if exc.code >= 500:
                    if attempt < 7:
                        time.sleep(5 * attempt)
                        continue
                    raise GitHubError(
                        f"GitHub 服务暂时不可用（HTTP {exc.code}）：{body}"
                    ) from exc

                raise GitHubError(
                    f"GitHub 搜索请求失败（HTTP {exc.code}）：{body}"
                ) from exc
            except urllib.error.URLError as exc:
                if attempt < 7:
                    time.sleep(5 * attempt)
                    continue
                raise GitHubError(f"GitHub 网络请求失败：{exc.reason}") from exc

        raise GitHubError("GitHub 搜索请求多次重试后仍然失败。")


def build_query(start: date, end: date, stars_lo: int, stars_hi: int | None) -> str:
    created = (
        start.isoformat() if start == end else f"{start.isoformat()}..{end.isoformat()}"
    )
    if stars_hi is None:
        stars = f"stars:>={stars_lo}"
    elif stars_lo == stars_hi:
        stars = f"stars:{stars_lo}"
    else:
        stars = f"stars:{stars_lo}..{stars_hi}"
    return f"created:{created} {stars} fork:false mirror:false archived:false"


def split_star_range(lo: int, hi: int | None) -> tuple[tuple[int, int | None], tuple[int, int | None]] | None:
    """把星数区间切成两半；返回两组 (lo, hi)。"""
    if hi is None:
        mid = max(lo + 1, lo * 2)
        return (lo, mid - 1), (mid, None)
    if lo < hi:
        mid = (lo + hi) // 2
        return (lo, mid), (mid + 1, hi)
    return None


class Collector:
    def __init__(self, config: dict[str, Any], client: GitHubClient, today: date) -> None:
        self.config = config
        self.client = client
        self.today = today
        self.candidates: dict[str, dict[str, Any]] = {}
        self.stats = {"windows": 0, "warnings": 0}
        self._search_calls = 0

    def _remember(self, item: dict[str, Any]) -> None:
        full_name = item.get("full_name")
        if not full_name:
            return
        stars = int(item.get("stargazers_count") or 0)
        old = self.candidates.get(full_name)
        if old is None or stars >= int(old.get("stargazers_count") or 0):
            self.candidates[full_name] = item

    def collect_segment(
        self,
        start: date,
        end: date,
        stars_lo: int,
        stars_hi: int | None,
        depth: int = 0,
    ) -> None:
        query = build_query(start, end, stars_lo, stars_hi)
        # 先用一页探测 total_count；若大于 1000，就切分日期或星数区间。
        first = self.client.search(query, page=1, per_page=100)
        self._search_calls += 1
        total_count = int(first.get("total_count") or 0)

        if total_count > SEARCH_RESULT_CAP:
            if start < end and depth < 16:
                mid = start + (end - start) // 2
                self.collect_segment(start, mid, stars_lo, stars_hi, depth + 1)
                self.collect_segment(
                    mid + timedelta(days=1), end, stars_lo, stars_hi, depth + 1
                )
                return

            split = split_star_range(stars_lo, stars_hi)
            if split and depth < 20:
                (lo1, hi1), (lo2, hi2) = split
                self.collect_segment(start, end, lo1, hi1, depth + 1)
                self.collect_segment(start, end, lo2, hi2, depth + 1)
                return

            log(f"[warn] 无法继续拆分，仅取前 1000 条：{query}")
            self.stats["warnings"] += 1

        items = list(first.get("items") or [])
        pages = min(max(1, (total_count + 99) // 100), MAX_PAGES)
        for page in range(2, pages + 1):
            more = self.client.search(query, page=page, per_page=100)
            self._search_calls += 1
            items.extend(more.get("items") or [])

        for item in items:
            self._remember(item)

        self.stats["windows"] += 1
        log(
            f"[collect] {start}~{end} stars:{stars_lo}..{stars_hi or '∞'} "
            f"total={total_count} fetched={len(items)}"
        )

    def collect(self) -> dict[str, dict[str, Any]]:
        max_age = int(self.config["max_age_days"])
        min_stars = int(self.config["min_stars_tracked"])
        cutoff = self.today - timedelta(days=max_age)

        # 按月切窗口，降低单个查询超过 1000 条的概率。
        cursor = cutoff
        while cursor <= self.today:
            window_end = min(cursor + timedelta(days=29), self.today)
            self.collect_segment(cursor, window_end, min_stars, None)
            cursor = window_end + timedelta(days=1)

        log(
            f"[collect] 采集完成：{len(self.candidates)} 个候选仓库，"
            f"搜索请求 {self.client.search_requests} 次"
        )
        return self.candidates


class CandidateFilter:
    def __init__(self, config: dict[str, Any]) -> None:
        self.config = config
        self.exclude_orgs = {x.lower() for x in config.get("exclude_orgs", [])}
        self.exclude_repo_patterns = [
            re.compile(p, re.IGNORECASE)
            for p in config.get("exclude_repo_patterns", [])
        ]
        self.exclude_text_patterns = [
            re.compile(p, re.IGNORECASE)
            for p in config.get("exclude_text_patterns", [])
        ]
        self.exclude_topics = {x.lower() for x in config.get("exclude_topics", [])}

    def is_eligible(self, item: dict[str, Any], cutoff: date) -> bool:
        full_name = str(item.get("full_name") or "")
        if "/" not in full_name:
            return False
        if item.get("fork") or item.get("archived") or item.get("mirror_url"):
            return False
        if int(item.get("stargazers_count") or 0) < int(
            self.config["min_stars_visible"]
        ):
            return False

        created_raw = str(item.get("created_at") or "")[:10]
        if not created_raw:
            return False
        try:
            created = date.fromisoformat(created_raw)
        except ValueError:
            return False
        if created < cutoff:
            return False

        owner, name = full_name.split("/", 1)
        if owner.lower() in self.exclude_orgs:
            return False

        name_lower = name.lower()
        if any(p.search(name_lower) for p in self.exclude_repo_patterns):
            return False

        description = str(item.get("description") or "").lower()
        if any(p.search(description) for p in self.exclude_text_patterns):
            return False

        topics = {str(t).lower() for t in (item.get("topics") or [])}
        if topics & self.exclude_topics:
            return False

        return True


def snapshot_path(day: date) -> Path:
    return SNAPSHOT_DIR / f"{day.isoformat()}.json.gz"


def save_snapshot(day: date, candidates: dict[str, dict[str, Any]], generated_at: datetime) -> None:
    SNAPSHOT_DIR.mkdir(parents=True, exist_ok=True)
    payload = {
        "date": day.isoformat(),
        "collected_at": generated_at.isoformat(timespec="seconds"),
        "stars": {
            full_name: int(item.get("stargazers_count") or 0)
            for full_name, item in candidates.items()
        },
        "count": len(candidates),
    }
    target = snapshot_path(day)
    with gzip.open(target, "wt", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
    log(f"[snapshot] 已写入 {target.relative_to(ROOT)}（{len(candidates)} 条）")


def load_snapshot(day: date) -> dict[str, int] | None:
    target = snapshot_path(day)
    if not target.exists():
        return None
    try:
        with gzip.open(target, "rt", encoding="utf-8") as handle:
            payload = json.load(handle)
        stars = payload.get("stars") or {}
        return {str(k): int(v) for k, v in stars.items()}
    except Exception as exc:  # 损坏的快照不应阻止网站生成
        log(f"[warn] 读取快照失败 {target.name}: {exc}")
        return None


def snapshot_dates() -> list[date]:
    if not SNAPSHOT_DIR.exists():
        return []
    dates: list[date] = []
    for path in SNAPSHOT_DIR.glob("*.json.gz"):
        try:
            dates.append(date.fromisoformat(path.name[:10]))
        except ValueError:
            continue
    return sorted(set(dates))


def prune_snapshots(today: date, retention_days: int) -> None:
    keep_from = today - timedelta(days=retention_days)
    for path in SNAPSHOT_DIR.glob("*.json.gz"):
        try:
            day = date.fromisoformat(path.name[:10])
        except ValueError:
            continue
        if day < keep_from:
            path.unlink()
            log(f"[cleanup] 删除过期快照 {path.name}")


def clean_description(text: Any, max_chars: int) -> str:
    if not text:
        return ""
    value = re.sub(r"\s+", " ", str(text)).strip()
    if len(value) > max_chars:
        value = value[: max_chars - 1].rstrip() + "…"
    return value


def build_meta(today: date, config: dict[str, Any], now: datetime) -> dict[str, Any]:
    repo_slug = os.environ.get("GITHUB_REPOSITORY", "")
    repo_url: str | None = None
    site_url: str | None = None
    if repo_slug:
        repo_url = f"https://github.com/{repo_slug}"
        owner, repo = repo_slug.split("/", 1)
        if repo.lower() == f"{owner}.github.io".lower():
            site_url = f"https://{owner}.github.io/"
        else:
            site_url = f"https://{owner}.github.io/{repo}/"
    if os.environ.get("SITE_URL"):
        site_url = os.environ["SITE_URL"].rstrip("/") + "/"
    if os.environ.get("REPO_URL"):
        repo_url = os.environ["REPO_URL"]

    return {
        "generated_at": now.isoformat(timespec="seconds"),
        "window_days": int(config["window_days"]),
        "window_start": None,
        "window_end": today.isoformat(),
        "status": "warming_up",
        "days_collected": 0,
        "days_remaining": int(config["window_days"]),
        "first_snapshot": None,
        "tracked_repos": 0,
        "eligible_repos": 0,
        "ranked_repos": 0,
        "min_stars_tracked": int(config["min_stars_tracked"]),
        "min_stars_visible": int(config["min_stars_visible"]),
        "max_age_days": int(config["max_age_days"]),
        "site_title": config.get("site_title", "星速榜 · StarPulse"),
        "repo_url": repo_url,
        "site_url": site_url,
    }


def write_leaderboard(meta: dict[str, Any], repos: list[dict[str, Any]]) -> None:
    LEADERBOARD_PATH.parent.mkdir(parents=True, exist_ok=True)
    payload = {"meta": meta, "repos": repos}
    with LEADERBOARD_PATH.open("w", encoding="utf-8") as handle:
        json.dump(payload, handle, ensure_ascii=False, separators=(",", ":"))
        handle.write("\n")
    log(
        f"[leaderboard] 已写入 {LEADERBOARD_PATH.relative_to(ROOT)}"
        f"（{len(repos)} 个仓库，状态：{meta['status']}）"
    )


def collect_and_build(config: dict[str, Any], today: date, now: datetime) -> None:
    token = os.environ.get("GITHUB_TOKEN") or None
    client = GitHubClient(token)
    if not token:
        log("[warn] 没有 GITHUB_TOKEN，将使用匿名限流，完整采集会非常慢。")
        log("[warn] 本地测试请只跑小范围，正式采集交给 GitHub Actions。")

    collector = Collector(config, client, today)
    candidates = collector.collect()
    filter_ = CandidateFilter(config)

    save_snapshot(today, candidates, now)

    dates = snapshot_dates()
    earliest = dates[0] if dates else today
    elapsed = (today - earliest).days

    # 目标基准日；允许因偶发漏采而最多补 2 天。
    target = today - timedelta(days=int(config["window_days"]))
    base_candidates = [d for d in dates if d <= target]
    base_date: date | None = None
    if base_candidates:
        candidate_base = base_candidates[-1]
        if (today - candidate_base).days <= int(config["window_days"]) + 2:
            base_date = candidate_base

    meta = build_meta(today, config, now)
    meta["tracked_repos"] = len(candidates)
    meta["first_snapshot"] = earliest.isoformat() if dates else None
    meta["days_collected"] = elapsed + 1
    meta["days_remaining"] = max(0, int(config["window_days"]) - elapsed)

    cutoff = today - timedelta(days=int(config["max_age_days"]))
    eligible = [
        item
        for item in candidates.values()
        if filter_.is_eligible(item, cutoff)
    ]
    meta["eligible_repos"] = len(eligible)

    repos: list[dict[str, Any]] = []
    before: dict[str, int] | None = None
    if base_date is not None:
        before = load_snapshot(base_date)
        if before is None:
            log("[warn] 基准快照损坏，本次按数据积累中处理。")
            base_date = None

    if base_date is not None and before is not None:
        for item in eligible:
            full_name = str(item["full_name"])
            stars = int(item.get("stargazers_count") or 0)
            previous = before.get(full_name)
            if previous is None:
                continue
            gain = stars - previous
            if gain <= 0:
                continue
            repos.append(
                {
                    "f": full_name,
                    "d": clean_description(
                        item.get("description"),
                        int(config["max_description_chars"]),
                    ),
                    "l": item.get("language"),
                    "s": stars,
                    "g": gain,
                    "c": str(item.get("created_at") or "")[:10],
                }
            )
        repos.sort(key=lambda r: (-r["g"], -r["s"], r["f"]))
        repos = repos[: int(config["max_ranked_repos"])]
        meta.update(
            {
                "status": "ok",
                "window_start": base_date.isoformat(),
                "window_days": (today - base_date).days,
                "window_end": today.isoformat(),
                "days_collected": (today - earliest).days + 1,
                "days_remaining": 0,
                "ranked_repos": len(repos),
            }
        )
        log(
            f"[rank] 基准日 {base_date}，窗口 {(today - base_date).days} 天，"
            f"上榜仓库 {len(repos)} 个。"
        )
    else:
        log(
            f"[warmup] 还需要 {meta['days_remaining']} 天才能生成首份周榜"
            f"（已有快照 {len(dates)} 天）。"
        )

    write_leaderboard(meta, repos)
    prune_snapshots(today, int(config["snapshot_retention_days"]))


def main() -> int:
    config = load_config()
    tz = ZoneInfo(config.get("timezone", "Asia/Shanghai"))
    now = datetime.now(tz)
    today = now.date()
    log(f"=== 星速榜采集 {today.isoformat()} ({now.isoformat(timespec='seconds')}) ===")
    try:
        collect_and_build(config, today, now)
    except GitHubError as exc:
        print(f"[error] {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
