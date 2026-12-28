// Rewrites the "Currently working on" line between the status markers of a README.
// Usage, from the repository root: node design/paper/update-status.mjs [README path]
// Any failure exits with an error before writing, so the existing line stays as it is.
import { readFileSync, writeFileSync } from 'node:fs';

const LOGIN = 'Sekharendu';
const API = process.env.GITHUB_API_URL ?? 'https://api.github.com';
const file = process.argv[2] ?? 'design/paper/README.draft.md';
const BLOCK = /(<!-- status:start[^>]*-->\n)[\s\S]*?(\n<!-- status:end -->)/;

async function get(path) {
  const headers = { Accept: 'application/vnd.github+json', 'User-Agent': 'profile-readme-status' };
  if (process.env.GITHUB_TOKEN) headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  const response = await fetch(API + path, { headers, signal: AbortSignal.timeout(30000) });
  if (response.status === 409) return []; // an empty repository has no commits
  if (!response.ok) throw new Error(`GitHub API returned ${response.status} for ${path}`);
  return response.json();
}

const text = readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
if (!BLOCK.test(text)) throw new Error(`No status markers in ${file}`);

// The profile repository is skipped: its own daily commits would always be the latest.
const repos = (await get(`/users/${LOGIN}/repos?type=owner&sort=pushed&per_page=100`))
  .filter(repo => !repo.private && !repo.fork && !repo.archived && repo.name.toLowerCase() !== LOGIN.toLowerCase())
  .slice(0, 5);
let latest;
for (const repo of repos) {
  // Ask for commits by this account, so pushes by bots or other people do not count.
  const [commit] = await get(`/repos/${repo.full_name}/commits?author=${LOGIN}&per_page=1`);
  const date = commit?.commit.committer.date;
  if (date && (!latest || date > latest.date)) latest = { date, repo };
}
if (!latest) throw new Error('No public commits found');

const day = new Date(latest.date).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'long', year: 'numeric' });
const line = `<em>Currently working on</em> [${latest.repo.name}](${latest.repo.html_url}). Last public commit: ${day}.`;
writeFileSync(file, text.replace(BLOCK, (_, open, close) => open + line + close));
console.log(line);
