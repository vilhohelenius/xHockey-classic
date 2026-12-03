"""Overview cards: fixed rules over the aggregate tables of the latest season. No models, no text generation.

One row per card entry; the web page only groups and shows them, so a new card (skaters) needs no web change.
"""
import pandas as pd

TOP = 3


def pick(df, window, strength):
    return df[(df.window == window) & (df.strength == strength)].set_index("id")


def share(df, name):
    return 100 * df[f"{name}_for"] / (df[f"{name}_for"] + df[f"{name}_against"])


def highlights(teams, goalies, skaters, through, war=None):
    """teams, goalies, skaters, war: one season of the aggregate tables (id column still called "id")."""
    rows = []

    def card(title, description, link, source, values, text, detail, largest=True):
        values = values.dropna()
        values = values.nlargest(TOP) if largest else values.nsmallest(TOP)
        order = len({r["card"] for r in rows})
        for position, (key, value) in enumerate(values.items()):
            r = source.loc[key]
            rows.append({"section": section, "card": order, "position": position, "title": title, "description": description,
                         "link": link, "team": r.get("abbrev", r.get("team")), "player": int(key) if "name" in source.columns else 0, "name": r.get("name", r.get("abbrev")),
                         "value": text.format(value), "detail": detail(key, r), "through": through})

    every, five = pick(teams, "season", "all"), pick(teams, "season", "5on5")
    goalie = pick(goalies, "season", "all")
    goalie = goalie[goalie.gp >= round(every.gp.max() / 4)]
    xgf = share(five, "xg")
    section = "Recent form"
    if every.gp.max() > 10:  # before that the last 10 games are the season
        recent = share(pick(teams, "l10", "5on5"), "xg")
        change = recent - xgf
        trend = lambda key, _: f"xGF% {recent[key]:.1f} in last 10, {xgf[key]:.1f} season"
        for title, largest in (("Trending up", True), ("Trending down", False)):
            card(title, "Change in 5on5 xGF%: last 10 games against the whole season.", "/teams?window=l10",
                 five, change[change > 0] if largest else change[change < 0], "{:+.1f}", trend, largest)

    section = "Teams this season"
    finishing = every.goals_for - every.xg_for
    goals = lambda _, r: f"{r.goals_for:.0f} goals, {r.xg_for:.1f} expected"
    for title, largest in (("Hot finishing", True), ("Cold finishing", False)):
        card(title, "Goals scored minus expected goals, all strengths.", "/teams?strength=all&tab=shooting",
             every, finishing, "{:+.1f}", goals, largest)

    gap = share(five, "goals") - xgf
    results = lambda key, r: f"GF% {share(five, 'goals')[key]:.1f}, xGF% {xgf[key]:.1f}"
    for title, largest in (("Results ahead of play", True), ("Play ahead of results", False)):
        card(title, "5on5 goal share minus expected goal share. Large gaps tend to shrink.", "/teams",
             five, gap[gap > 0] if largest else gap[gap < 0], "{:+.1f}", results, largest)

    danger = five.high_shots_for / five.toi * 3600
    card("Most high danger chances", "High danger attempts per 60 minutes at 5on5.", "/teams?tab=chances&view=p60",
         five, danger, "{:.2f}", lambda _, r: f"{r.high_shots_for:.0f} in {r.gp:.0f} GP")

    section = "Skaters this season"
    skater = pick(skaters, "season", "all")
    finishing = skater.goals - skater.xg
    scored = lambda _, r: f"{r.goals:.0f} goals, {r.xg:.1f} expected"
    for title, largest in (("Hot shooters", True), ("Cold shooters", False)):
        card(title, "Goals minus individual expected goals, all strengths.", "/players?sort=gax" + ("" if largest else "&dir=asc"),
             skater, finishing, "{:+.1f}", scored, largest)
    card("Most expected goals", "Individual expected goals, all strengths.", "/players?sort=xg",
         skater, skater.xg, "{:.1f}", scored)

    def best_score(window, title):
        rows = pick(skaters, window, "all")
        rows = rows[rows.gp >= max(1, round(rows.gp.max() / 2))]
        card(title, "Average Game Score per game, all strengths.", "/players?sort=gs" + ("" if window == "season" else f"&window={window}"),
             rows, rows.gs / rows.gp, "{:.2f}", lambda _, r: f"{r.goals:.0f} G, {r.a1 + r.a2:.0f} A in {r.gp:.0f} GP")

    best_score("season", "Best Game Score")
    if every.gp.max() > 10:
        best_score("l10", "Best Game Score, last 10")

    if war is not None:
        section = "Wins above replacement"
        players = war.set_index("id")
        players = players[players.position != "G"]
        parts = lambda _, r: f"{r.gp:.0f} GP, offence {r.ev_off + r.pp_off:+.1f}, defence {r.ev_def + r.pk_def:+.1f}"
        card("Most WAR", "Wins above replacement, skaters.", "/players?tab=war", players, players.war, "{:.1f}", parts)
        card("Best even strength defence", "Wins from even strength defence, skaters.", "/players?tab=war&sort=ev_def",
             players, players.ev_def, "{:.1f}", parts)
        regulars = players[players.toi_ev >= players.toi_ev.max() / 4]
        card("Best RAPM", "Even strength offence plus defence, expected goals per 60. A quarter of the top ice time at least.",
             "/players?tab=war&sort=rapm_off", regulars, regulars.rapm_off + regulars.rapm_def, "{:+.2f}",
             lambda _, r: f"offence {r.rapm_off:+.2f}, defence {r.rapm_def:+.2f}")

    section = "Goalies this season"
    gsax = goalie.xga - goalie.gsax_goals
    saves = lambda _, r: f"{r.gp:.0f} GP, {r.gsax_goals:.0f} goals on {r.xga:.1f} expected"
    for title, largest in (("Goalies above expected", True), ("Goalies below expected", False)):
        card(title, "Goals saved above expected (GSAx), all strengths.", "/goalies", goalie, gsax, "{:+.1f}", saves, largest)

    control = 100 * (goalie.rebound - goalie.x_rebound) / goalie.unblocked
    card("Best rebound control", "Rebounds allowed minus expected, per 100 unblocked attempts faced. Lower is better.",
         "/goalies?tab=rebounds", goalie, control, "{:+.2f}",
         lambda _, r: f"{r.rebound:.0f} rebounds, {r.x_rebound:.1f} expected", largest=False)
    return pd.DataFrame(rows)
