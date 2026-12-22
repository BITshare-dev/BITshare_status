const HISTORY_DAYS = 90;
const DAY_MS = 86_400_000;
const TEXT = {
    up: '主站运行正常',
    unstable: '主站连接有波动',
    down: '主站线路异常，可先用备用站点',
    unknown: '暂时无法获取主站状态',
};

const $ = (id) => document.getElementById(id);
const toDay = (value) => new Date(new Date(value).getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
const shiftDay = (day, offset) => new Date(Date.parse(day) + offset * DAY_MS).toISOString().slice(0, 10);
const formatTime = (value) => new Date(value).toLocaleString('zh-CN', {
    timeZone: 'Asia/Shanghai', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

let records = null;
let month = null; // YYYY-MM
let bars = [];

async function getJson(path) {
    const response = await fetch(path, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
}

function renderStatus(data) {
    const state = Object.hasOwn(TEXT, data?.status) ? data.status : 'unknown';
    $('banner').dataset.state = state;
    $('bannerTitle').textContent = TEXT[state];
    $('bannerDetail').textContent = data?.checkedAt ? `最后检查：${formatTime(data.checkedAt)}` : '';
}

// 每分钟检测一次，失败次数约等于异常分钟数
function levelOf(day) {
    if (!day?.total) return 'none';
    const failed = day.total - day.ok;
    if (failed <= 1) return 'ok';
    if (failed < 15) return 'minor';
    return failed < 60 ? 'partial' : 'major';
}

// 向下取整，有过失败就不会显示成 100%
const percent = (ok, total) => `${(Math.floor((ok / total) * 10_000) / 100).toFixed(2)}%`;

function formatDuration(ms) {
    const minutes = Math.max(1, Math.round(ms / 60_000));
    if (minutes < 60) return `${minutes} 分钟`;
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return rest ? `${hours} 小时 ${rest} 分钟` : `${hours} 小时`;
}

function renderBars() {
    const byDay = new Map(records.days.map((d) => [d.day, d]));
    bars = Array.from({ length: HISTORY_DAYS }, (_, i) => {
        const day = shiftDay(records.today, i - HISTORY_DAYS + 1);
        return { day, data: byDay.get(day) };
    });
    $('bars').replaceChildren(...bars.map(({ data }) => {
        const bar = document.createElement('span');
        bar.dataset.level = levelOf(data);
        return bar;
    }));

    const total = records.days.reduce((n, d) => n + d.total, 0);
    const ok = records.days.reduce((n, d) => n + d.ok, 0);
    const abnormal = bars.filter(({ data }) => !['ok', 'none'].includes(levelOf(data))).length;
    $('uptime').textContent = total ? `${percent(ok, total)} 可用` : '暂无数据';
    $('bars').setAttribute('aria-label', total
        ? `已有 ${records.days.length} 天数据，可用率 ${percent(ok, total)}，${abnormal} 天有异常`
        : '暂无数据');
}

const incidentDays = (i) => {
    const last = i.end ? toDay(i.end) : records.today;
    const days = [];
    for (let day = toDay(i.start); day <= last; day = shiftDay(day, 1)) days.push(day);
    return days;
};

function renderCalendar() {
    const [year, mon] = month.split('-').map(Number);
    const count = new Date(Date.UTC(year, mon, 0)).getUTCDate();
    const lead = (new Date(Date.UTC(year, mon - 1, 1)).getUTCDay() + 6) % 7; // 周一开头
    const affected = new Set(records.incidents.flatMap(incidentDays));
    const recorded = new Set(records.days.map((d) => d.day));

    const cells = [...'一二三四五六日'].map((text) => ({ text, className: 'weekday' }));
    for (let i = 0; i < lead; i += 1) cells.push({ text: '', className: '' });
    for (let d = 1; d <= count; d += 1) {
        const day = `${month}-${String(d).padStart(2, '0')}`;
        const classes = [];
        if (affected.has(day)) classes.push('incident');
        else if (!recorded.has(day)) classes.push('idle');
        if (day === records.today) classes.push('today');
        cells.push({ text: d, className: classes.join(' '), label: affected.has(day) ? `${d} 日，有故障` : null });
    }
    $('calendar').replaceChildren(...cells.map(({ text, className, label }) => {
        const cell = document.createElement('span');
        cell.textContent = text;
        cell.className = className;
        if (label) cell.setAttribute('aria-label', label);
        return cell;
    }));

    const list = records.incidents.filter((i) => incidentDays(i).some((day) => day.startsWith(month)));
    const items = list.map((i) => {
        const item = document.createElement('li');
        const range = document.createElement('span');
        const duration = document.createElement('span');
        range.textContent = i.end ? `${formatTime(i.start)} 至 ${formatTime(i.end)}` : `${formatTime(i.start)} 开始`;
        duration.textContent = i.end ? `持续 ${formatDuration(new Date(i.end) - new Date(i.start))}` : '仍在持续';
        item.append(range, duration);
        return item;
    });
    if (!items.length) {
        const item = document.createElement('li');
        const hasData = records.days.some((d) => d.day.startsWith(month));
        item.textContent = hasData ? '本月没有故障记录' : '本月没有监测数据';
        items.push(item);
    }
    $('incidents').replaceChildren(...items);

    $('monthLabel').textContent = `${year} 年 ${mon} 月`;
    $('prevMonth').disabled = month <= (records.days[0]?.day ?? records.today).slice(0, 7);
    $('nextMonth').disabled = month >= records.today.slice(0, 7);
}

function moveMonth(offset) {
    const [year, mon] = month.split('-').map(Number);
    month = new Date(Date.UTC(year, mon - 1 + offset, 1)).toISOString().slice(0, 7);
    renderCalendar();
}

function hideTooltip() {
    $('tooltip').hidden = true;
    $('bars').querySelector('.active')?.classList.remove('active');
}

function showTooltip(event) {
    if (!bars.length) return;
    const box = $('bars').getBoundingClientRect();
    const index = Math.min(bars.length - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * bars.length)));
    const { day, data } = bars[index];
    hideTooltip();
    $('bars').children[index].classList.add('active');

    const tip = $('tooltip');
    tip.textContent = data?.total
        ? `${day}\n可用率 ${percent(data.ok, data.total)}\n检测 ${data.total} 次，失败 ${data.total - data.ok} 次`
        : `${day}\n无数据`;
    tip.hidden = false;
    const left = box.left + ((index + 0.5) / bars.length) * box.width - tip.offsetWidth / 2;
    tip.style.left = `${Math.max(8, Math.min(left, document.documentElement.clientWidth - tip.offsetWidth - 8))}px`;
    tip.style.top = `${box.bottom + 8}px`;
}

async function refresh() {
    const [status, latest] = await Promise.allSettled([getJson('/status'), getJson('/history')]);
    renderStatus(status.value);
    if (latest.status === 'fulfilled') {
        records = latest.value;
        month ??= records.today.slice(0, 7);
        hideTooltip();
        renderBars();
        renderCalendar();
    } else if (!records) {
        $('uptime').textContent = '历史数据加载失败，稍后会自动重试';
        $('bars').setAttribute('aria-label', '历史数据加载失败');
    }
}

$('prevMonth').addEventListener('click', () => moveMonth(-1));
$('nextMonth').addEventListener('click', () => moveMonth(1));
$('prevMonth').disabled = true;
$('nextMonth').disabled = true;
$('bars').addEventListener('pointermove', showTooltip);
$('bars').addEventListener('pointerdown', showTooltip);
$('bars').addEventListener('pointerleave', hideTooltip);
addEventListener('scroll', hideTooltip, { passive: true });

refresh();
setInterval(() => { if (!document.hidden) refresh(); }, 60_000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
