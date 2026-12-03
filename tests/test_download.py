import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "pipeline"))
import download  # noqa: E402


def test_parse_report():
    cell = '<td align="center" class="x">{}</td>'
    row = lambda *c: "<tr>" + "".join(cell.format(v) for v in c) + "</tr>"
    html = ('<tr><td class="playerHeading + border" colspan="8">6 DOE, JOHN</td></tr>'
            + row("1", "1", "1:22 / 18:38", "2:06 / 17:54", "00:44", "&nbsp;")
            + row("2", "OT", "4:50 / 0:10", "5:00 / 0:00", "00:10", "G")
            + row("1", "7", "00:47", "05:35", "05:35", "00:00"))  # period summary, not a shift
    assert download.parse_report(html, 10, {6: 99}) == [[99, 10, 1, 82, 126], [99, 10, 4, 290, 300]]


def test_matches_boxscore():
    side = {"forwards": [{"playerId": 99, "toi": "00:44"}], "defense": [], "goalies": []}
    empty = {"forwards": [], "defense": [], "goalies": []}
    box = {"playerByGameStats": {"homeTeam": side, "awayTeam": empty}}
    assert download.matches([[99, 10, 1, 0, 40]], box)  # within 5 s
    assert not download.matches([[99, 10, 1, 0, 30]], box)
    assert not download.matches([], box)


if __name__ == "__main__":
    for test in (test_parse_report, test_matches_boxscore):
        test()
        print("ok", test.__name__)
