/* 星速榜 · StarPulse — 页面逻辑 */
(function () {
  'use strict';

  const DATA_URL = 'data/leaderboard.json';
  const THEME_KEY = 'starpulse-theme';
  const PAGE_SIZE = 50;
  const NUMBER_FORMAT = new Intl.NumberFormat('zh-CN');
  const DATE_TIME_FORMAT = new Intl.DateTimeFormat('zh-CN', {
    timeZone: 'Asia/Shanghai',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
  const CANVAS_FONT_STACK =
    '"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Source Han Sans SC", -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';

  const LANGUAGE_COLORS = {
    Python: '#3572A5',
    JavaScript: '#f1e05a',
    TypeScript: '#3178c6',
    Java: '#b07219',
    Go: '#00ADD8',
    Rust: '#dea584',
    'C++': '#f34b7d',
    C: '#555555',
    'C#': '#178600',
    Kotlin: '#A97BFF',
    Swift: '#F05138',
    Ruby: '#701516',
    PHP: '#4F5D95',
    Shell: '#89e051',
    HTML: '#e34c26',
    CSS: '#563d7c',
    'Jupyter Notebook': '#DA5B0B',
    Vue: '#41b883',
    Svelte: '#ff3e00',
    Astro: '#ff5a03',
    Dart: '#00B4AB',
    'Objective-C': '#438eff',
    Lua: '#000080',
    Zig: '#ec915c',
    Nix: '#7e7eff',
    Dockerfile: '#384d54',
    Makefile: '#427819',
    CMake: '#DA3434',
    Elixir: '#6e4a7e',
    Scala: '#c22d40',
    R: '#198CE7',
    Julia: '#a270ba',
    Haskell: '#5e5086',
    Clojure: '#db5855',
    OCaml: '#3be133',
    Erlang: '#B83998',
    Perl: '#0298c3',
    'PowerShell': '#012456',
    MDX: '#fcb32c',
    SCSS: '#c6538c',
    Sass: '#a53b70',
    'Vim Script': '#199f4b',
    'F#': '#b845fc',
    'Dart': '#00B4AB',
    Solidity: '#AA6746',
    Move: '#4a5a8a',
    Cairo: '#ff4a48',
    Gleam: '#ffaff3',
    Odin: '#60AFFE',
    Mojo: '#ff4c1f',
    Raku: '#0000fb',
  };

  const el = (id) => document.getElementById(id);
  const els = {
    themeToggle: el('themeToggle'),
    shareButton: el('shareButton'),
    updatedLine: el('updatedLine'),
    heroLede: el('heroLede'),
    warmupIntro: el('warmupIntro'),
    statTracked: el('statTracked'),
    statRanked: el('statRanked'),
    statLanguages: el('statLanguages'),
    statRankedNote: el('statRankedNote'),
    loadingState: el('loadingState'),
    warmupState: el('warmupState'),
    warmupBar: el('warmupBar'),
    warmupProgressText: el('warmupProgressText'),
    warmupTracked: el('warmupTracked'),
    warmupEta: el('warmupEta'),
    errorState: el('errorState'),
    errorText: el('errorText'),
    retryButton: el('retryButton'),
    leaderboardSection: el('leaderboardSection'),
    searchInput: el('searchInput'),
    languageSelect: el('languageSelect'),
    minStarsInput: el('minStarsInput'),
    minGainInput: el('minGainInput'),
    createdSelect: el('createdSelect'),
    sortSelect: el('sortSelect'),
    listTitle: el('listTitle'),
    listSub: el('listSub'),
    matchCount: el('matchCount'),
    resetFilters: el('resetFilters'),
    board: el('board'),
    repoRows: el('repoRows'),
    emptyState: el('emptyState'),
    loadMore: el('loadMore'),
    shownCount: el('shownCount'),
    repoLink: el('repoLink'),
    repoLinkFallback: el('repoLinkFallback'),
    shareDialog: el('shareDialog'),
    sharePreview: el('sharePreview'),
    closeDialog: el('closeDialog'),
    downloadImage: el('downloadImage'),
    nativeShare: el('nativeShare'),
    toast: el('toast'),
  };

  const state = {
    meta: null,
    repos: [],
    filtered: [],
    visible: PAGE_SIZE,
    language: '',
    search: '',
    minStars: 1000,
    defaultMinStars: 1000,
    minGain: 0,
    createdDays: 0,
    sort: 'gain',
    loadedOnce: false,
    loading: false,
    shareUrl: null,
    shareFile: null,
    toastTimer: null,
  };

  /* ---------- 小工具 ---------- */
  function debounce(fn, wait) {
    let timer = null;
    return function debounced() {
      const args = arguments;
      window.clearTimeout(timer);
      timer = window.setTimeout(() => fn.apply(this, args), wait);
    };
  }

  function formatNumber(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '—';
    return NUMBER_FORMAT.format(Math.round(number));
  }

  function formatPercent(value) {
    if (!Number.isFinite(value)) return '';
    if (value >= 1000) return `${formatNumber(value)}%`;
    if (value >= 100) return `${Math.round(value)}%`;
    return `${value.toFixed(1)}%`;
  }

  function formatDateTime(value) {
    if (!value) return '';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return DATE_TIME_FORMAT.format(date);
  }

  function formatChineseDate(date) {
    try {
      return new Intl.DateTimeFormat('zh-CN', {
        timeZone: 'Asia/Shanghai',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }).format(date);
    } catch (error) {
      return date.toLocaleDateString();
    }
  }

  function languageColor(language) {
    if (!language) return '#8b949e';
    return LANGUAGE_COLORS[language] || '#8b949e';
  }

  function githubUrl(fullName) {
    const parts = String(fullName || '').split('/');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return 'https://github.com';
    return `https://github.com/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}`;
  }

  function repoSlug(fullName) {
    const parts = String(fullName || '').split('/');
    return {
      owner: parts[0] || '',
      name: parts[1] || String(fullName || ''),
    };
  }

  function showToast(message) {
    if (!els.toast) return;
    els.toast.textContent = message;
    els.toast.classList.add('show');
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => {
      els.toast.classList.remove('show');
    }, 2600);
  }

  function setView(view) {
    const views = {
      loading: els.loadingState,
      warmup: els.warmupState,
      error: els.errorState,
      leaderboard: els.leaderboardSection,
    };
    Object.keys(views).forEach((name) => {
      const node = views[name];
      if (node) node.hidden = name !== view;
    });
  }

  /* ---------- 主题 ---------- */
  function applyThemeUi(theme) {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme === 'light' ? '#f4f6fb' : '#070b16');
    if (els.themeToggle) {
      els.themeToggle.setAttribute(
        'aria-label',
        theme === 'light' ? '切换到深色模式' : '切换到浅色模式'
      );
    }
  }

  function toggleTheme() {
    const current = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    const next = current === 'light' ? 'dark' : 'light';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(THEME_KEY, next);
    } catch (error) {
      /* 隐私模式下 localStorage 可能不可用 */
    }
    applyThemeUi(next);
  }

  /* ---------- 数据加载 ---------- */
  async function loadData() {
    if (state.loading) return;
    state.loading = true;
    setView('loading');
    els.shareButton.disabled = true;
    els.updatedLine.textContent = '正在加载数据…';

    try {
      const response = await fetch(DATA_URL, { cache: 'no-store' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      if (!data || !data.meta) {
        throw new Error('数据格式不正确');
      }

      const firstLoad = !state.loadedOnce;
      state.meta = data.meta;
      state.repos = Array.isArray(data.repos) ? data.repos : [];
      state.filtered = [];

      const defaultMin = Number(state.meta.min_stars_visible || state.meta.default_min_stars) || 1000;
      state.defaultMinStars = Math.max(1, Math.round(defaultMin));

      if (firstLoad) {
        const params = new URLSearchParams(window.location.search);
        const rawMin = Number(params.get('min'));
        state.search = params.get('q') || '';
        state.language = params.get('lang') || '';
        state.minStars =
          Number.isFinite(rawMin) && rawMin > 0
            ? Math.max(state.defaultMinStars, Math.round(rawMin))
            : state.defaultMinStars;
        const rawGain = Number(params.get('gain'));
        state.minGain =
          Number.isFinite(rawGain) && rawGain > 0 ? Math.round(rawGain) : 0;
        const rawAge = Number(params.get('age'));
        state.createdDays = [7, 30, 90, 180, 365].includes(rawAge) ? rawAge : 0;
        const rawSort = params.get('sort');
        state.sort = ['gain', 'stars', 'new'].includes(rawSort) ? rawSort : 'gain';

        els.searchInput.value = state.search;
        els.minStarsInput.min = String(state.defaultMinStars);
        els.minStarsInput.value = String(state.minStars);
        els.minGainInput.value = String(state.minGain);
        els.createdSelect.value = String(state.createdDays);
        els.sortSelect.value = state.sort;
      }

      buildLanguageOptions();
      const languageExists = Array.from(els.languageSelect.options).some(
        (option) => option.value === state.language
      );
      if (!languageExists) state.language = '';
      els.languageSelect.value = state.language;

      updateStats();
      updateRepoLink();

      if (state.meta.status === 'ok') {
        setView('leaderboard');
        updateUpdatedLine();
        applyFilters();
        els.shareButton.disabled = state.repos.length === 0;
      } else {
        setView('warmup');
        updateWarmup();
        updateUpdatedLine();
        els.shareButton.disabled = true;
      }

      state.loadedOnce = true;
    } catch (error) {
      console.error('[starpulse] 加载失败', error);
      setView('error');
      els.errorText.textContent = '无法获取最新数据，请检查网络后重试。';
      els.updatedLine.textContent = '数据加载失败';
      els.shareButton.disabled = true;
    } finally {
      state.loading = false;
    }
  }

  function updateStats() {
    if (!state.meta) return;
    const tracked = Number(state.meta.tracked_repos) || 0;
    const minStars = Number(state.meta.min_stars_visible) || state.defaultMinStars;
    els.statTracked.textContent = tracked ? formatNumber(tracked) : '—';
    els.statRanked.textContent =
      state.meta.status === 'ok' ? formatNumber(state.repos.length) : '—';
    els.statRankedNote.textContent = `默认 ≥${formatNumber(minStars)} stars`;
    const languages = new Set(state.repos.map((repo) => repo.l || '其他'));
    els.statLanguages.textContent = languages.size ? formatNumber(languages.size) : '—';

    const days = Number(state.meta.window_days) || 7;
    els.heroLede.textContent = `GitHub 不提供历史星数。星速榜每天记录一次 star 快照，再对比 ${days} 天前的数据，按真实净增星数排行。`;
    updateListHeading();
  }

  function updateUpdatedLine() {
    if (!state.meta) return;
    if (state.meta.status === 'ok') {
      const parts = [];
      if (state.meta.window_start && state.meta.window_end) {
        parts.push(
          `数据窗口 ${state.meta.window_start} → ${state.meta.window_end}（近 ${state.meta.window_days} 天）`
        );
      }
      const updated = formatDateTime(state.meta.generated_at);
      if (updated) parts.push(`更新于 ${updated}（北京时间）`);
      els.updatedLine.textContent = parts.join(' · ') || '数据已更新';
    } else if (state.meta.first_snapshot) {
      els.updatedLine.textContent = '数据积累中：快照每天自动记录一次，首份周榜生成前请耐心等待';
    } else {
      els.updatedLine.textContent = '数据积累中：等待首次采集完成';
    }
  }

  function updateWarmup() {
    if (!state.meta) return;
    const totalDays = Math.max(1, Number(state.meta.window_days) || 7);
    const remaining = Math.max(0, Number(state.meta.days_remaining) || 0);
    const collected = Math.max(0, Number(state.meta.days_collected) || 0);
    const elapsed = Math.max(0, totalDays - remaining);

    els.warmupBar.style.width = `${Math.min(100, Math.round((elapsed / totalDays) * 100))}%`;
    els.warmupIntro.textContent = `GitHub 不提供历史星数，所以首份周榜需要从首次采集起等待 ${totalDays} 天，才能拿到完整的 ${totalDays} 天差值。之后每天自动更新。`;
    els.warmupProgressText.textContent = `已连续采集 ${collected} 天，还需 ${remaining} 天`;
    els.warmupTracked.textContent = state.meta.tracked_repos
      ? `已追踪 ${formatNumber(state.meta.tracked_repos)} 个项目`
      : '等待首次采集';

    let etaText = '';
    if (state.meta.window_end) {
      const base = new Date(`${state.meta.window_end}T00:00:00`);
      if (!Number.isNaN(base.getTime())) {
        base.setDate(base.getDate() + remaining);
        if (remaining > 0) {
          etaText = `首份周榜预计在 ${formatChineseDate(base)} 生成；之后每天自动更新。`;
        } else {
          etaText = '数据快准备好了，稍后会自动生成首份周榜。';
        }
      }
    }
    els.warmupEta.textContent = etaText || '首份周榜生成后，这里会自动展示榜单。';
  }

  function updateRepoLink() {
    const url = state.meta && state.meta.repo_url;
    if (url) {
      els.repoLink.href = url;
      els.repoLink.hidden = false;
      els.repoLinkFallback.hidden = true;
    } else {
      els.repoLink.hidden = true;
      els.repoLinkFallback.hidden = false;
    }
  }

  function buildLanguageOptions() {
    const counts = new Map();
    let noLanguage = 0;
    state.repos.forEach((repo) => {
      if (repo.l) {
        counts.set(repo.l, (counts.get(repo.l) || 0) + 1);
      } else {
        noLanguage += 1;
      }
    });

    const entries = Array.from(counts.entries()).sort((a, b) => {
      if (b[1] !== a[1]) return b[1] - a[1];
      return String(a[0]).localeCompare(String(b[0]));
    });

    const fragment = document.createDocumentFragment();
    fragment.appendChild(
      new Option(`全部语言（${formatNumber(state.repos.length)}）`, '')
    );
    entries.forEach(([language, count]) => {
      fragment.appendChild(new Option(`${language}（${formatNumber(count)}）`, language));
    });
    if (noLanguage > 0) {
      fragment.appendChild(new Option(`其他（${formatNumber(noLanguage)}）`, '__none__'));
    }
    els.languageSelect.replaceChildren(fragment);
  }

  /* ---------- 筛选与渲染 ---------- */
  function readMinStars() {
    const raw = els.minStarsInput.value.trim();
    const parsed = Number(raw);
    const value =
      Number.isFinite(parsed) && parsed > 0
        ? Math.max(state.defaultMinStars, Math.round(parsed))
        : state.defaultMinStars;
    state.minStars = value;
    return value;
  }

  function readMinGain() {
    const raw = els.minGainInput.value.trim();
    const parsed = Number(raw);
    const value = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
    state.minGain = value;
    return value;
  }

  function compareRepos(a, b) {
    const sort = state.sort;
    if (sort === 'stars') {
      const stars = (Number(b.s) || 0) - (Number(a.s) || 0);
      if (stars) return stars;
      const gain = (Number(b.g) || 0) - (Number(a.g) || 0);
      if (gain) return gain;
    } else if (sort === 'new') {
      const created = String(b.c || '').localeCompare(String(a.c || ''));
      if (created) return created;
      const gain = (Number(b.g) || 0) - (Number(a.g) || 0);
      if (gain) return gain;
    } else {
      const gain = (Number(b.g) || 0) - (Number(a.g) || 0);
      if (gain) return gain;
      const stars = (Number(b.s) || 0) - (Number(a.s) || 0);
      if (stars) return stars;
    }
    return String(a.f || '').localeCompare(String(b.f || ''));
  }

  function updateListHeading() {
    if (!state.meta) return;
    const days = Number(state.meta.window_days) || 7;
    let title;
    let subtitle;
    if (state.sort === 'stars') {
      title = days === 7 ? '本周高星榜' : `近 ${days} 天高星榜`;
      subtitle = '按总 star 数排序';
    } else if (state.sort === 'new') {
      title = days === 7 ? '本周新秀榜' : `近 ${days} 天新秀榜`;
      subtitle = '按创建时间从新到旧排序';
    } else {
      title = days === 7 ? '本周飙升榜' : `近 ${days} 天飙升榜`;
      subtitle = `按近 ${days} 天净增 star 数排序`;
    }
    els.listTitle.textContent = title;
    els.listSub.textContent = subtitle;
  }

  function applyFilters() {
    if (!state.meta) return;
    const search = state.search.trim().toLowerCase();
    const language = state.language;
    const minStars = state.minStars;
    const minGain = state.minGain;
    const createdDays = state.createdDays;
    let createdCutoff = null;
    if (createdDays > 0) {
      const baseValue = state.meta.window_end || new Date().toISOString().slice(0, 10);
      const baseTime = Date.parse(`${baseValue}T00:00:00Z`);
      if (Number.isFinite(baseTime)) {
        createdCutoff = baseTime - createdDays * 24 * 60 * 60 * 1000;
      }
    }

    state.filtered = state.repos.filter((repo) => {
      const stars = Number(repo.s) || 0;
      if (stars < minStars) return false;
      if ((Number(repo.g) || 0) < minGain) return false;
      if (createdCutoff !== null) {
        const createdAt = Date.parse(`${repo.c || ''}T00:00:00Z`);
        if (!Number.isFinite(createdAt) || createdAt < createdCutoff) return false;
      }
      if (language) {
        if (language === '__none__') {
          if (repo.l) return false;
        } else if (repo.l !== language) {
          return false;
        }
      }
      if (search) {
        const haystack = `${repo.f || ''} ${repo.d || ''} ${repo.l || ''}`.toLowerCase();
        if (!haystack.includes(search)) return false;
      }
      return true;
    });
    state.filtered.sort(compareRepos);

    renderRows();
    updateListMeta();
    updateListHeading();
    updateUrl();
  }

  function makeCell(className, role) {
    const cell = document.createElement('div');
    cell.className = `cell ${className}`;
    cell.setAttribute('role', role || 'cell');
    return cell;
  }

  function renderRows() {
    const fragment = document.createDocumentFragment();
    const rows = state.filtered.slice(0, state.visible);

    rows.forEach((repo, index) => {
      const fullName = String(repo.f || '');
      if (!fullName) return;
      const rank = index + 1;
      const row = document.createElement('div');
      row.className = 'repo-row';
      row.setAttribute('role', 'row');

      const rankCell = makeCell('rank');
      if (rank <= 3) {
        const badge = document.createElement('span');
        badge.className = `rank-badge rank-${rank}`;
        badge.textContent = String(rank);
        rankCell.appendChild(badge);
      } else {
        rankCell.textContent = String(rank);
      }

      const repoCell = makeCell('repo');
      const link = document.createElement('a');
      link.className = 'repo-link';
      link.href = githubUrl(fullName);
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.setAttribute('aria-label', `打开 ${fullName} 的 GitHub 页面`);
      const { owner, name } = repoSlug(fullName);
      const ownerSpan = document.createElement('span');
      ownerSpan.className = 'repo-owner';
      ownerSpan.textContent = `${owner}/`;
      const nameSpan = document.createElement('span');
      nameSpan.className = 'repo-name';
      nameSpan.textContent = name;
      link.append(ownerSpan, nameSpan);
      repoCell.appendChild(link);
      if (repo.d) {
        const description = document.createElement('p');
        description.className = 'repo-desc';
        description.textContent = repo.d;
        repoCell.appendChild(description);
      }

      const gainCell = makeCell('gain');
      const stars = Number(repo.s) || 0;
      const gain = Number(repo.g) || 0;
      const previous = stars - gain;
      const gainValue = document.createElement('span');
      gainValue.className = 'gain-value';
      gainValue.textContent = `+${formatNumber(gain)}`;
      gainCell.appendChild(gainValue);
      if (previous > 0) {
        const percentage = (gain / previous) * 100;
        if (Number.isFinite(percentage)) {
          const pct = document.createElement('span');
          pct.className = 'gain-pct';
          pct.textContent = `+${formatPercent(percentage)}`;
          gainCell.appendChild(pct);
        }
      }

      const starsCell = makeCell('stars');
      starsCell.textContent = formatNumber(stars);

      const langCell = makeCell('lang');
      const dot = document.createElement('span');
      dot.className = 'lang-dot';
      dot.style.backgroundColor = languageColor(repo.l);
      const langName = document.createElement('span');
      langName.textContent = repo.l || '其他';
      langCell.append(dot, langName);

      const createdCell = makeCell('created');
      createdCell.textContent = repo.c || '—';

      row.append(rankCell, repoCell, gainCell, starsCell, langCell, createdCell);
      fragment.appendChild(row);
    });

    els.repoRows.replaceChildren(fragment);
  }

  function updateListMeta() {
    const total = state.filtered.length;
    const filtersActive =
      Boolean(state.search.trim()) ||
      Boolean(state.language) ||
      state.minStars !== state.defaultMinStars ||
      state.minGain > 0 ||
      state.createdDays > 0 ||
      state.sort !== 'gain';

    els.matchCount.textContent = `${formatNumber(total)} 个项目`;
    els.resetFilters.hidden = !filtersActive;
    els.loadMore.hidden = total <= state.visible;
    els.loadMore.textContent = `加载更多（还有 ${formatNumber(total - state.visible)} 个）`;
    els.shownCount.textContent = total
      ? `已显示 ${formatNumber(Math.min(state.visible, total))} / ${formatNumber(total)}`
      : '';
    els.emptyState.hidden = total !== 0;
    els.board.hidden = total === 0;
    els.shareButton.disabled = total === 0;
  }

  function updateUrl() {
    try {
      const params = new URLSearchParams();
      if (state.language) params.set('lang', state.language);
      const query = state.search.trim();
      if (query) params.set('q', query);
      if (state.minStars !== state.defaultMinStars) params.set('min', String(state.minStars));
      if (state.minGain > 0) params.set('gain', String(state.minGain));
      if (state.createdDays > 0) params.set('age', String(state.createdDays));
      if (state.sort !== 'gain') params.set('sort', state.sort);
      const search = params.toString();
      const next = `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`;
      window.history.replaceState(null, '', next);
    } catch (error) {
      /* file:// 或受限环境忽略 URL 同步 */
    }
  }

  function resetFilters() {
    state.search = '';
    state.language = '';
    state.minStars = state.defaultMinStars;
    state.minGain = 0;
    state.createdDays = 0;
    state.sort = 'gain';
    state.visible = PAGE_SIZE;
    els.searchInput.value = '';
    els.languageSelect.value = '';
    els.minStarsInput.value = String(state.defaultMinStars);
    els.minGainInput.value = '0';
    els.createdSelect.value = '0';
    els.sortSelect.value = 'gain';
    applyFilters();
  }

  /* ---------- 分享图片 ---------- */
  function sharePalette() {
    const light = document.documentElement.dataset.theme === 'light';
    if (light) {
      return {
        bg1: '#f8faff',
        bg2: '#eef2fb',
        card: '#ffffff',
        cardStroke: '#dbe3f0',
        text: '#0f172a',
        muted: '#5a6780',
        faint: '#637085',
        accent: '#2563eb',
        accent2: '#7c3aed',
        accent3: '#db2777',
        gain: '#15803d',
        glow: 'rgba(124, 92, 255, 0.12)',
        rankBg: '#eef2fa',
        rankText: '#475569',
        rank1: '#f8c65a',
        rank2: '#c7d2e5',
        rank3: '#e69b6b',
      };
    }
    return {
      bg1: '#070b16',
      bg2: '#101a33',
      card: '#111a31',
      cardStroke: '#263455',
      text: '#f3f6ff',
      muted: '#9aa7c7',
      faint: '#7885a6',
      accent: '#7dd3fc',
      accent2: '#a78bfa',
      accent3: '#f472b6',
      gain: '#4ade80',
      glow: 'rgba(124, 92, 255, 0.22)',
      rankBg: '#1b2744',
      rankText: '#cbd5e1',
      rank1: '#f8c65a',
      rank2: '#c7d2e5',
      rank3: '#e69b6b',
    };
  }

  function roundRectPath(ctx, x, y, width, height, radius) {
    const r = Math.min(radius, width / 2, height / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + width, y, x + width, y + height, r);
    ctx.arcTo(x + width, y + height, x, y + height, r);
    ctx.arcTo(x, y + height, x, y, r);
    ctx.arcTo(x, y, x + width, y, r);
    ctx.closePath();
  }

  function fitText(ctx, value, maxWidth) {
    const text = String(value == null ? '' : value);
    if (!text) return '';
    if (ctx.measureText(text).width <= maxWidth) return text;
    let low = 0;
    let high = text.length;
    while (low < high) {
      const mid = Math.ceil((low + high) / 2);
      const candidate = `${text.slice(0, mid).trimEnd()}…`;
      if (ctx.measureText(candidate).width <= maxWidth) low = mid;
      else high = mid - 1;
    }
    return `${text.slice(0, low).trimEnd()}…`;
  }

  function shareHeadline() {
    const days = Number(state.meta && state.meta.window_days) || 7;
    if (state.sort === 'stars') return 'GitHub 新项目高星榜';
    if (state.sort === 'new') return 'GitHub 最新创建的项目';
    return `近 ${days} 天 GitHub 升星最快`;
  }

  function shareSortLabel() {
    if (state.sort === 'stars') return '按总 star 排序';
    if (state.sort === 'new') return '按创建时间排序';
    return '按净增 star 排序';
  }

  function drawShareCanvas(list) {
    const meta = state.meta || {};
    const palette = sharePalette();
    const width = 1080;
    const headerHeight = 300;
    const cardHeight = 108;
    const cardGap = 12;
    const footerHeight = 160;
    const count = list.length;
    const height = headerHeight + count * (cardHeight + cardGap) + footerHeight;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return canvas;

    const left = 64;
    const right = width - 64;

    const background = ctx.createLinearGradient(0, 0, width, height);
    background.addColorStop(0, palette.bg1);
    background.addColorStop(1, palette.bg2);
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);

    const glow = ctx.createRadialGradient(width * 0.85, 0, 0, width * 0.85, 0, width * 0.78);
    glow.addColorStop(0, palette.glow);
    glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `600 24px ${CANVAS_FONT_STACK}`;
    ctx.fillStyle = palette.accent;
    ctx.fillText('STARPULSE · 每周榜单', left, 82);

    const title = shareHeadline();
    ctx.font = `800 60px ${CANVAS_FONT_STACK}`;
    const titleGradient = ctx.createLinearGradient(left, 0, right, 0);
    titleGradient.addColorStop(0, palette.accent);
    titleGradient.addColorStop(0.58, palette.accent2);
    titleGradient.addColorStop(1, palette.accent3);
    ctx.fillStyle = titleGradient;
    ctx.fillText(fitText(ctx, title, right - left), left, 162);

    ctx.font = `500 24px ${CANVAS_FONT_STACK}`;
    ctx.fillStyle = palette.muted;
    const windowText = `${meta.window_start || '—'} → ${meta.window_end || '—'} · ${shareSortLabel()}`;
    ctx.fillText(fitText(ctx, windowText, right - left), left, 214);

    ctx.font = `500 20px ${CANVAS_FONT_STACK}`;
    ctx.fillStyle = palette.faint;
    ctx.fillText(
      fitText(ctx, `周增 = 今日总 star 数 − 窗口起点总 star 数`, right - left),
      left,
      254
    );

    let y = headerHeight;
    list.forEach((repo, index) => {
      const rank = index + 1;
      ctx.fillStyle = palette.card;
      roundRectPath(ctx, left, y, right - left, cardHeight, 22);
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = palette.cardStroke;
      ctx.stroke();

      const centerX = left + 48;
      const centerY = y + cardHeight / 2;
      ctx.beginPath();
      ctx.arc(centerX, centerY, 20, 0, Math.PI * 2);
      ctx.fillStyle =
        rank <= 3 ? palette[`rank${rank}`] : palette.rankBg;
      ctx.fill();
      if (rank > 3) {
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = palette.cardStroke;
        ctx.stroke();
      }
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `800 22px ${CANVAS_FONT_STACK}`;
      ctx.fillStyle = rank <= 3 ? '#1a1304' : palette.rankText;
      ctx.fillText(String(rank), centerX, centerY + 1);

      const textX = left + 88;
      const metaWidth = 250;
      const textWidth = right - metaWidth - textX - 18;

      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.font = `700 30px ${CANVAS_FONT_STACK}`;
      ctx.fillStyle = palette.text;
      ctx.fillText(fitText(ctx, repo.f || '', textWidth), textX, y + 36);

      if (repo.d) {
        ctx.font = `400 20px ${CANVAS_FONT_STACK}`;
        ctx.fillStyle = palette.muted;
        ctx.fillText(fitText(ctx, repo.d, textWidth), textX, y + 76);
      }

      ctx.textAlign = 'right';
      ctx.font = `800 32px ${CANVAS_FONT_STACK}`;
      ctx.fillStyle = palette.gain;
      ctx.fillText(`+${formatNumber(repo.g)}`, right - 28, y + 34);

      ctx.font = `500 19px ${CANVAS_FONT_STACK}`;
      ctx.fillStyle = palette.faint;
      const metaParts = [`总星 ${formatNumber(repo.s)}`];
      if (repo.l) metaParts.push(repo.l);
      ctx.fillText(
        fitText(ctx, metaParts.join(' · '), metaWidth),
        right - 28,
        y + 76
      );

      y += cardHeight + cardGap;
    });

    ctx.strokeStyle = palette.cardStroke;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, y + 24);
    ctx.lineTo(right, y + 24);
    ctx.stroke();

    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'left';
    ctx.font = `700 24px ${CANVAS_FONT_STACK}`;
    ctx.fillStyle = palette.text;
    ctx.fillText('星速榜 · StarPulse', left, y + 68);

    ctx.font = `400 18px ${CANVAS_FONT_STACK}`;
    ctx.fillStyle = palette.faint;
    const footnote = '数据来源 GitHub · 仅统计近一年新建 · 已排除大厂/教程类仓库';
    ctx.fillText(fitText(ctx, footnote, right - left), left, y + 102);

    let site = '';
    if (meta.site_url) {
      site = String(meta.site_url).replace(/^https?:\/\//, '');
    } else if (/^https?:/.test(window.location.protocol)) {
      site = `${window.location.host}${window.location.pathname}`;
    }
    if (site) {
      ctx.textAlign = 'right';
      ctx.font = `500 18px ${CANVAS_FONT_STACK}`;
      ctx.fillStyle = palette.accent;
      ctx.fillText(fitText(ctx, site, 430), right, y + 68);
    }

    return canvas;
  }

  function cleanupShare() {
    if (state.shareUrl) {
      URL.revokeObjectURL(state.shareUrl);
      state.shareUrl = null;
    }
    state.shareFile = null;
    if (els.sharePreview) els.sharePreview.removeAttribute('src');
    if (els.nativeShare) els.nativeShare.hidden = true;
  }

  function openShareDialog() {
    if (!state.meta || state.meta.status !== 'ok' || state.filtered.length === 0) {
      showToast('还没有可分享的榜单数据');
      return;
    }
    const top = state.filtered.slice(0, 10);
    const canvas = drawShareCanvas(top);
    canvas.toBlob((blob) => {
      if (!blob) {
        showToast('生成图片失败，请重试');
        return;
      }
      cleanupShare();
      state.shareUrl = URL.createObjectURL(blob);
      const fileName = `starpulse-top10-${state.meta.window_end || 'latest'}.png`;
      if (typeof File !== 'undefined') {
        try {
          state.shareFile = new File([blob], fileName, { type: 'image/png' });
        } catch (error) {
          state.shareFile = null;
        }
      }
      els.sharePreview.src = state.shareUrl;
      const canNativeShare = Boolean(
        state.shareFile &&
          navigator.canShare &&
          navigator.canShare({ files: [state.shareFile] })
      );
      els.nativeShare.hidden = !canNativeShare;
      if (typeof els.shareDialog.showModal === 'function') {
        els.shareDialog.showModal();
      } else {
        els.shareDialog.setAttribute('open', '');
      }
    }, 'image/png');
  }

  function closeShareDialog() {
    if (typeof els.shareDialog.close === 'function') {
      els.shareDialog.close();
    } else {
      els.shareDialog.removeAttribute('open');
      cleanupShare();
    }
  }

  function downloadShareImage() {
    if (!state.shareUrl) return;
    const link = document.createElement('a');
    link.href = state.shareUrl;
    link.download =
      (state.shareFile && state.shareFile.name) ||
      `starpulse-top10-${state.meta.window_end || 'latest'}.png`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    showToast('图片已生成，正在下载');
  }

  async function nativeShareImage() {
    if (!state.shareFile || !navigator.share) return;
    try {
      await navigator.share({
        files: [state.shareFile],
        title: '星速榜 · StarPulse',
        text:
          state.sort === 'gain' ? `${shareHeadline()}的项目` : shareHeadline(),
      });
    } catch (error) {
      if (error && error.name === 'AbortError') return;
      console.error('[starpulse] 分享失败', error);
      showToast('系统分享不可用，可以下载图片后保存');
    }
  }

  /* ---------- 事件绑定 ---------- */
  function bindEvents() {
    els.themeToggle.addEventListener('click', toggleTheme);
    els.shareButton.addEventListener('click', openShareDialog);
    els.retryButton.addEventListener('click', loadData);
    els.closeDialog.addEventListener('click', closeShareDialog);
    els.downloadImage.addEventListener('click', downloadShareImage);
    els.nativeShare.addEventListener('click', nativeShareImage);

    els.shareDialog.addEventListener('click', (event) => {
      if (event.target === els.shareDialog) closeShareDialog();
    });
    els.shareDialog.addEventListener('close', cleanupShare);

    els.searchInput.addEventListener(
      'input',
      debounce(() => {
        if (!state.meta) return;
        state.search = els.searchInput.value;
        state.visible = PAGE_SIZE;
        applyFilters();
      }, 140)
    );

    els.languageSelect.addEventListener('change', () => {
      if (!state.meta) return;
      state.language = els.languageSelect.value;
      state.visible = PAGE_SIZE;
      applyFilters();
    });

    els.minStarsInput.addEventListener(
      'input',
      debounce(() => {
        if (!state.meta) return;
        readMinStars();
        state.visible = PAGE_SIZE;
        applyFilters();
      }, 260)
    );

    els.minStarsInput.addEventListener('change', () => {
      if (!state.meta) return;
      const value = readMinStars();
      els.minStarsInput.value = String(value);
      state.visible = PAGE_SIZE;
      applyFilters();
    });

    els.minGainInput.addEventListener(
      'input',
      debounce(() => {
        if (!state.meta) return;
        readMinGain();
        state.visible = PAGE_SIZE;
        applyFilters();
      }, 260)
    );

    els.minGainInput.addEventListener('change', () => {
      if (!state.meta) return;
      const value = readMinGain();
      els.minGainInput.value = String(value);
      state.visible = PAGE_SIZE;
      applyFilters();
    });

    els.createdSelect.addEventListener('change', () => {
      if (!state.meta) return;
      state.createdDays = Number(els.createdSelect.value) || 0;
      state.visible = PAGE_SIZE;
      applyFilters();
    });

    els.sortSelect.addEventListener('change', () => {
      if (!state.meta) return;
      state.sort = els.sortSelect.value || 'gain';
      state.visible = PAGE_SIZE;
      applyFilters();
    });

    els.resetFilters.addEventListener('click', resetFilters);

    els.loadMore.addEventListener('click', () => {
      state.visible += PAGE_SIZE;
      renderRows();
      updateListMeta();
    });
  }

  function init() {
    const initialTheme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    applyThemeUi(initialTheme);
    bindEvents();
    loadData();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
