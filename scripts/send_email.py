#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""发送「星速榜」每周邮件。

读取 docs/data/leaderboard.json，取近 7 天升星最快的 Top 10，通过 SMTP 发送。
需要在仓库的 Actions Secrets 中配置：
  SMTP_HOST / SMTP_PORT / SMTP_USER / SMTP_PASS / MAIL_TO
可选：MAIL_FROM / SMTP_SECURITY(ssl|starttls|none) / SITE_URL
"""
from __future__ import annotations

import argparse
import html
import json
import os
import smtplib
import sys
from email.message import EmailMessage
from email.utils import formatdate, getaddresses
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LEADERBOARD_PATH = ROOT / "docs" / "data" / "leaderboard.json"


def log(message: str) -> None:
    print(message, flush=True)


def site_url() -> str | None:
    env_url = os.environ.get("SITE_URL")
    if env_url:
        return env_url.rstrip("/") + "/"
    repo_slug = os.environ.get("GITHUB_REPOSITORY", "")
    if not repo_slug:
        return None
    owner, repo = repo_slug.split("/", 1)
    if repo.lower() == f"{owner}.github.io".lower():
        return f"https://{owner}.github.io/"
    return f"https://{owner}.github.io/{repo}/"


def repo_url(full_name: str) -> str:
    return f"https://github.com/{full_name}"


def build_email(data: dict) -> tuple[str, str, str]:
    meta = data.get("meta") or {}
    repos = data.get("repos") or []
    window_days = int(meta.get("window_days") or 7)
    window_start = meta.get("window_start") or ""
    window_end = meta.get("window_end") or ""
    visible = [
        repo for repo in repos if int(repo.get("s") or 0) >= int(meta.get("min_stars_visible") or 1000)
    ][:10]

    title = "星速榜 · StarPulse"
    subject = f"星速榜｜近 {window_days} 天 GitHub 升星最快 TOP {len(visible)}（{window_end}）"
    url = site_url() or "#"

    rows_html: list[str] = []
    rows_text: list[str] = []
    for index, repo in enumerate(visible, start=1):
        full_name = html.escape(str(repo.get("f") or ""))
        description = html.escape(str(repo.get("d") or ""))
        language = html.escape(str(repo.get("l") or "其他"))
        stars = int(repo.get("s") or 0)
        gain = int(repo.get("g") or 0)
        repo_link = html.escape(repo_url(str(repo.get("f") or "")), quote=True)
        rows_html.append(
            f"""
            <tr>
              <td style="padding:12px 8px;border-top:1px solid #e5e7eb;font-size:18px;color:#6b7280;vertical-align:top;width:32px;">{index}</td>
              <td style="padding:12px 8px;border-top:1px solid #e5e7eb;vertical-align:top;">
                <a href="{repo_link}" style="color:#111827;font-weight:700;text-decoration:none;font-size:15px;">{full_name}</a>
                <div style="color:#6b7280;font-size:12px;line-height:1.5;margin-top:4px;">{description}</div>
              </td>
              <td style="padding:12px 8px;border-top:1px solid #e5e7eb;text-align:right;vertical-align:top;white-space:nowrap;">
                <div style="color:#15803d;font-weight:800;font-size:15px;">+{gain:,}</div>
                <div style="color:#6b7280;font-size:12px;">总星 {stars:,} · {language}</div>
              </td>
            </tr>
            """
        )
        rows_text.append(
            f"{index}. {repo.get('f')}  +{gain:,} stars / 总星 {stars:,}"
            + (f" / {repo.get('l')}" if repo.get("l") else "")
            + (f"\n   {repo.get('d')}" if repo.get("d") else "")
        )

    body_html = f"""<!doctype html>
<html lang="zh-CN">
<body style="margin:0;padding:0;background:#f3f4f6;">
  <div style="max-width:680px;margin:0 auto;padding:24px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',Arial,sans-serif;color:#111827;">
    <div style="background:#0f172a;border-radius:18px 18px 0 0;padding:26px 26px 22px;color:#fff;">
      <div style="font-size:13px;letter-spacing:1px;color:#a5b4fc;">STARPULSE · 每周周报</div>
      <div style="font-size:26px;font-weight:800;line-height:1.35;margin-top:8px;">近 {window_days} 天，GitHub 上升星最快的项目</div>
      <div style="font-size:13px;color:#cbd5e1;margin-top:10px;">数据窗口：{window_start} ~ {window_end}</div>
    </div>
    <div style="background:#fff;border-radius:0 0 18px 18px;padding:8px 20px 22px;">
      <table cellpadding="0" cellspacing="0" role="presentation" style="width:100%;border-collapse:collapse;">
        {''.join(rows_html)}
      </table>
      <div style="margin-top:22px;text-align:center;">
        <a href="{html.escape(url, quote=True)}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-weight:700;border-radius:999px;padding:12px 26px;font-size:14px;">查看完整榜单</a>
      </div>
      <p style="font-size:12px;line-height:1.7;color:#6b7280;margin:22px 0 0;">
        周增 = 今日 star 数 − {window_days} 天前 star 数。数据来自 GitHub Search API，每天采集一次；
        仅统计近一年新建、star 达到公开阈值的项目，已排除 fork、镜像、awesome/教程类仓库及大厂/知名组织。
      </p>
    </div>
    <div style="text-align:center;color:#9ca3af;font-size:11px;margin-top:14px;">{title} · 你可以在 GitHub 仓库的 Actions Secrets 中修改收件邮箱</div>
  </div>
</body>
</html>"""

    body_text = (
        f"{title}\n"
        f"近 {window_days} 天 GitHub 升星最快 TOP {len(visible)}\n"
        f"数据窗口：{window_start} ~ {window_end}\n\n"
        + "\n".join(rows_text)
        + f"\n\n完整榜单：{url}\n"
    )
    return subject, body_text, body_html


def build_test_email(meta: dict) -> tuple[str, str, str]:
    """生成一封独立的 SMTP 测试邮件，不依赖周榜是否已经积累完成。"""
    title = "星速榜 · StarPulse"
    url = site_url() or "#"
    if meta.get("status") == "ok":
        status_text = "当前周榜数据已就绪，正式周报会按每周一 09:00 发送。"
    else:
        status_text = "当前周榜仍在积累数据；首份完整周榜准备好后，正式周报会按每周一 09:00 发送。"

    subject = "星速榜｜SMTP 测试邮件"
    body_text = (
        "这是一封来自星速榜的测试邮件。\n\n"
        "如果你收到这封邮件，说明 GitHub Actions 的 SMTP 配置已经生效。\n"
        f"{status_text}\n\n"
        f"查看网站：{url}\n"
    )
    body_html = f"""<!doctype html>
<html lang="zh-CN">
<body style="margin:0;padding:0;background:#f3f4f6;">
  <div style="max-width:680px;margin:0 auto;padding:24px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',Arial,sans-serif;color:#111827;">
    <div style="background:#0f172a;border-radius:18px 18px 0 0;padding:26px 26px 22px;color:#fff;">
      <div style="font-size:13px;letter-spacing:1px;color:#a5b4fc;">STARPULSE · SMTP 测试</div>
      <div style="font-size:26px;font-weight:800;line-height:1.35;margin-top:8px;">测试邮件</div>
    </div>
    <div style="background:#fff;border-radius:0 0 18px 18px;padding:24px 22px;">
      <p style="font-size:15px;line-height:1.8;margin:0 0 10px;">这是一封来自星速榜的测试邮件。</p>
      <p style="font-size:15px;line-height:1.8;margin:0 0 10px;">如果你收到这封邮件，说明 GitHub Actions 的 SMTP 配置已经生效。</p>
      <p style="font-size:13px;line-height:1.7;color:#6b7280;margin:0 0 20px;">{html.escape(status_text)}</p>
      <div style="text-align:center;">
        <a href="{html.escape(url, quote=True)}" style="display:inline-block;background:#4f46e5;color:#fff;text-decoration:none;font-weight:700;border-radius:999px;padding:12px 26px;font-size:14px;">打开星速榜</a>
      </div>
    </div>
    <div style="text-align:center;color:#9ca3af;font-size:11px;margin-top:14px;">{title} · 你可以在 GitHub Actions Secrets 中修改收件邮箱</div>
  </div>
</body>
</html>"""
    return subject, body_text, body_html


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true", help="只打印邮件内容，不发送")
    parser.add_argument("--test", action="store_true", help="发送一封 SMTP 测试邮件，不依赖榜单状态")
    args = parser.parse_args()

    data = json.loads(LEADERBOARD_PATH.read_text(encoding="utf-8"))
    meta = data.get("meta") or {}
    if args.test:
        subject, body_text, body_html = build_test_email(meta)
    else:
        if meta.get("status") != "ok":
            log("[email] 周榜还在积累数据，跳过本次邮件。")
            return 0
        if not data.get("repos"):
            log("[email] 榜单为空，跳过本次邮件。")
            return 0
        subject, body_text, body_html = build_email(data)

    if args.dry_run:
        print("Subject:", subject)
        print(body_text)
        return 0

    host = os.environ.get("SMTP_HOST", "").strip()
    port_raw = os.environ.get("SMTP_PORT", "").strip()
    user = os.environ.get("SMTP_USER", "").strip()
    password = os.environ.get("SMTP_PASS", "")
    mail_to = os.environ.get("MAIL_TO", "").strip()
    mail_from = os.environ.get("MAIL_FROM", "").strip() or user
    security = os.environ.get("SMTP_SECURITY", "").strip().lower()

    if not host or not mail_to or not mail_from:
        log(
            "[email] 跳过：缺少 SMTP_HOST / MAIL_TO / MAIL_FROM（或 SMTP_USER）。"
            "请在仓库 Actions Secrets 中配置。"
        )
        return 0

    if user and not password:
        print(
            "[error] 缺少 SMTP_PASS：请在 Actions Secrets 中填写邮箱的 SMTP 授权码。",
            file=sys.stderr,
        )
        return 1

    port = int(port_raw) if port_raw else 465
    if not security:
        security = "ssl" if port == 465 else "starttls"

    recipients = [addr for _, addr in getaddresses([mail_to]) if addr]
    if not recipients:
        print("[error] MAIL_TO 不是有效邮箱地址。", file=sys.stderr)
        return 1

    message = EmailMessage()
    message["Subject"] = subject
    message["From"] = mail_from
    message["To"] = ", ".join(recipients)
    message["Date"] = formatdate(localtime=True)
    message.set_content(body_text)
    message.add_alternative(body_html, subtype="html")

    try:
        if security == "ssl":
            server = smtplib.SMTP_SSL(host, port, timeout=30)
        else:
            server = smtplib.SMTP(host, port, timeout=30)
        with server:
            server.ehlo()
            if security == "starttls":
                server.starttls()
                server.ehlo()
            if user and password:
                server.login(user, password)
            server.send_message(message)
        log(f"[email] 已发送本周周报到 {len(recipients)} 个收件人。")
    except Exception as exc:
        print(f"[error] 发送邮件失败：{exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
