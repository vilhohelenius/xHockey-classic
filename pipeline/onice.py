"""Shift charts -> who is on the ice, ice time by strength and skaters' on-ice and off-ice stats.

Conventions (validated in Morning Hockey): a shift covers the seconds start <= s < end; an event stamped t
belongs to the players with start < t <= end, a faceoff at t to those with start <= t < end.
The strength of each second is counted from the players on the ice.
"""
from collections import defaultdict


def seconds_on_ice(shifts):
    """{period: [set of player ids for each second]} from [player, team, period, start, end] rows."""
    ice = {}
    for player, _, period, start, end in shifts:
        if period > 4:
            continue
        seconds = ice.setdefault(period, [])
        seconds.extend(set() for _ in range(end - len(seconds)))
        for s in range(start, end):
            seconds[s].add(player)
    return ice


def situation(on, team_of, goalies, home):
    """The situationCode (away goalie, away skaters, home skaters, home goalie) of one second."""
    count = [0, 0, 0, 0]
    for player in on:
        if team_of[player] == home:
            count[3 if player in goalies else 2] += 1
        else:
            count[0 if player in goalies else 1] += 1
    return "".join(str(min(c, 9)) for c in count)
