"""The rating update (system_design §13.4): OpenSkill's Plackett-Luce model with its defaults."""

from math import sqrt

import pytest

from gatherx.ml.ratings import Rating, rate

START = Rating(25.0, 25 / 3)


def test_one_against_one_moves_both_by_the_same_step() -> None:
    [[winner], [loser]] = rate([[START], [START]], [1, 2])
    # Weng and Lin, algorithm 4, for two equal players: beta 25/6, tau 25/300, omega 1/2.
    variance = START.sigma**2 + (25 / 300) ** 2
    step = variance / sqrt(2 * (variance + (25 / 6) ** 2)) / 2
    assert winner.mu == pytest.approx(25 + step)
    assert loser.mu == pytest.approx(25 - step)
    assert winner.sigma == pytest.approx(loser.sigma)
    assert 0 < winner.sigma < START.sigma


def test_a_draw_between_equal_teams_moves_nobody_and_a_draw_with_a_stronger_one_does() -> None:
    equal = rate([[START], [START], [START]], [1, 1, 1])
    assert [team[0].mu for team in equal] == pytest.approx([25.0] * 3)
    [[weak], [strong]] = rate([[Rating(20.0, 25 / 3)], [Rating(30.0, 25 / 3)]], [1, 1])
    assert weak.mu > 20 and strong.mu < 30


def test_a_surprise_counts_more_than_an_expected_result() -> None:
    weak, strong = Rating(20.0, 25 / 3), Rating(30.0, 25 / 3)
    [[surprise], _] = rate([[weak], [strong]], [1, 2])
    [[expected], _] = rate([[strong], [weak]], [1, 2])
    assert surprise.mu - weak.mu > expected.mu - strong.mu > 0


def test_places_belong_to_their_teams_in_any_order() -> None:
    teams = [[Rating(20.0 + n, 8.0), Rating(30.0 - n, 7.0)] for n in range(4)]
    places = [3, 1, 3, 2]
    expected = rate(teams, places)
    order = [2, 0, 3, 1]
    mixed = rate([teams[n] for n in order], [places[n] for n in order])
    for position, n in enumerate(order):
        for found, wanted in zip(mixed[position], expected[n]):
            assert found == pytest.approx(wanted)
    # Skipped places say the same as places without a gap.
    assert rate(teams, [4, 1, 4, 3]) == expected


def test_what_goes_in_is_not_changed_and_teams_may_differ_in_size() -> None:
    teams = [[START], [START, START, START]]
    after = rate(teams, [1, 2])
    assert teams == [[START], [START, START, START]]
    assert [len(team) for team in after] == [1, 3]
    assert after[0][0].mu > 25 > after[1][0].mu
