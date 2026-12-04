// Starts the daily data update. GitHub's own schedule can run hours late or not at all.
const URL_ = "https://api.github.com/repos/vilhohelenius/xHockey-classic/actions/workflows/update.yml/dispatches";

export const isNine = (time) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Helsinki", hour: "numeric", hourCycle: "h23" }).format(time) === "09";

export default {
  async scheduled(event, env) {
    if (!isNine(event.scheduledTime)) return;
    const response = await fetch(URL_, {
      method: "POST",
      headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json", "User-Agent": "xhockey" },
      body: JSON.stringify({ ref: "main" }),
    });
    // Thrown so the failed run shows in the Worker's logs.
    if (!response.ok) throw new Error(`dispatch failed: ${response.status} ${await response.text()}`);
  },
};
