import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { regular, italic } from './glyphs.mjs';

// GitHub contribution dates use UTC. Clamp month subtraction at month end.
const end = new Date();
const start = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - 4, 1));
const lastDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
start.setUTCDate(Math.min(end.getUTCDate(), lastDay));
const iso = date => date.toISOString().slice(0, 10);
const from = iso(start);
const to = iso(end);
const query = `query { user(login: "Sekharendu") { contributionsCollection(from: "${from}T00:00:00Z", to: "${to}T23:59:59Z") { contributionCalendar { weeks { contributionDays { date contributionCount } } } } } }`;
let result;
if (process.env.GITHUB_TOKEN) {
  const response = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`GitHub API returned ${response.status}`);
  result = await response.json();
} else {
  // Local generation uses the existing GitHub CLI login without exposing credentials.
  result = JSON.parse(execFileSync('gh', ['api', 'graphql', '-f', `query=${query}`], { encoding: 'utf8' }));
}
if (result.errors) throw new Error(JSON.stringify(result.errors));
const days = result.data?.user?.contributionsCollection?.contributionCalendar?.weeks
  .flatMap(week => week.contributionDays)
  .filter(day => day.date >= from && day.date <= to)
  .sort((a, b) => a.date.localeCompare(b.date));
if (!days?.length) throw new Error('GitHub returned no contribution calendar');
const expected = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
if (days.length !== expected || days.some(day => !Number.isInteger(day.contributionCount) || day.contributionCount < 0)) {
  throw new Error('Incomplete or invalid contribution data; keeping previous graph');
}
const total = days.reduce((sum, day) => sum + day.contributionCount, 0);
const peak = days.reduce((a, b) => (b.contributionCount > a.contributionCount ? b : a));
const step = [1, 2, 5, 10, 20, 50, 100].find(s => peak.contributionCount / s <= 4) ?? 200;
const max = Math.max(step * 2, Math.ceil(peak.contributionCount / step) * step);
const n = value => +value.toFixed(1);
const month = (date, options) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', ...options });
const active = days.map((day, i) => ({ ...day, i })).filter(day => day.contributionCount > 0);

// Text as outlines, so the chart is set in the same typeface as the other figures.
function text(string, x, y, size, { font = regular, anchor = 'start', fill = '#c9c6be' } = {}) {
  const scale = size / 1000;
  const width = [...string].reduce((sum, letter) => sum + font[letter][0], 0) * scale;
  let pen = 0;
  const letters = [...string].map(letter => {
    const [advance, outline] = font[letter];
    const path = outline ? `<path transform="translate(${pen})" d="${outline}"/>` : '';
    pen += advance;
    return path;
  }).join('');
  const start = anchor === 'end' ? x - width : anchor === 'middle' ? x - width / 2 : x;
  return `<g fill="${fill}" transform="translate(${n(start)} ${n(y)}) scale(${scale})">${letters}</g>`;
}

function chart({ width, height, left, right, top, bottom, size, star }) {
  const x = index => left + 14 + index * (right - left - 28) / (days.length - 1);
  const y = count => bottom - count * (bottom - top) / max;
  const ticks = Array.from({ length: Math.floor(max / step) + 1 }, (_, i) => i * step).map(value =>
    `<path d="M${left} ${n(y(value))}H${right}" stroke="#fbf9f3" stroke-opacity="${value ? 0.12 : 0.5}"/>`
    + text(String(value), left - 14, y(value) + size / 3, size, { anchor: 'end' })).join('\n');
  const labels = days.map((day, i) => day.date.endsWith('-01') && x(i) < right - 40
    ? text(month(day.date, { month: 'short' }), x(i), bottom + size * 1.55, size, { anchor: 'middle' }) : '').filter(Boolean).join('\n');
  // One star per active day: height is the count, a quiet stem ties it to its date.
  const stems = active.map(day => `M${n(x(day.i))} ${bottom}V${n(y(day.contributionCount))}`).join('');
  const stars = active.map(day => `<circle cx="${n(x(day.i))}" cy="${n(y(day.contributionCount))}" r="${n(star * (1 + Math.sqrt(day.contributionCount / max)))}"/>`).join('\n');
  const peakX = x(days.indexOf(peak));
  const anchor = peakX > (left + right) / 2 ? 'end' : 'start';
  const peakLabel = peak.contributionCount
    ? text(`${peak.contributionCount} on ${month(peak.date, { month: 'long', day: 'numeric' })}`, peakX + (anchor === 'end' ? -16 : 16), y(peak.contributionCount) + 2, size, { font: italic, anchor, fill: '#fbf9f3' }) : '';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title desc">
<title id="title">Four months of GitHub activity</title>
<desc id="desc">Daily GitHub contributions from ${from} through ${to}. ${total} contributions, most on ${peak.date} (${peak.contributionCount}). Horizontal axis: date. Vertical axis: contributions per day.</desc>
<rect width="${width}" height="${height}" fill="#08080a"/>
${text('Contributions per day', left, size * 1.6, size)}
${ticks}
${labels}
<path d="${stems}" stroke="#fbf9f3" stroke-opacity="0.45" stroke-width="2"/>
<g fill="#fbf9f3">
${stars}
</g>
${peakLabel}
</svg>\n`;
}
mkdirSync('design/paper', { recursive: true });
writeFileSync('design/paper/activity.svg', chart({ width: 1200, height: 400, left: 64, right: 1160, top: 78, bottom: 336, size: 26, star: 3 }));
writeFileSync('design/paper/activity-phone.svg', chart({ width: 760, height: 540, left: 70, right: 736, top: 110, bottom: 460, size: 35, star: 3 }));
console.log(`Generated ${days.length} days (${from} to ${to}), ${total} contributions, peak ${peak.contributionCount} on ${peak.date}.`);
