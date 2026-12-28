from turns import Turns


def test_the_longest_waiting_goes_first() -> None:
    t = Turns()
    assert t.ask("wren", now=0)
    assert not t.ask("ilex", now=1)
    assert not t.ask("maya", now=2)
    t.done()
    assert not t.ask("maya", now=3)
    assert t.ask("ilex", now=3)


def test_someone_who_was_spoken_to_goes_ahead_but_not_for_ever() -> None:
    t = Turns()
    t.ask("wren", now=0)
    t.ask("ilex", now=1)
    t.ask("maya", now=2, spoken_to=True)
    t.done()
    assert not t.ask("ilex", now=2.5)
    assert t.ask("maya", now=2.5, spoken_to=True)
    for now in range(3, 40):
        t.ask("ilex", now=now)
    t.done()
    assert not t.ask("maya", now=39.5, spoken_to=True)  # ilex has waited long enough
    assert t.ask("ilex", now=39.5)


def test_someone_who_stopped_asking_does_not_hold_up_the_rest() -> None:
    t = Turns()
    t.ask("wren", now=0)
    t.ask("ilex", now=1)  # then falls asleep
    t.done()
    assert not t.ask("maya", now=2)
    assert t.ask("maya", now=9)
