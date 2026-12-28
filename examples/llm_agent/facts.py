"""What people say about themselves, kept in their own words.

"I'm re-reading Dracula" is noted as exactly that, by the one who says it and by the one who hears
it: nothing is summed up by a model, so nothing can go wrong in the summing up. A few plain rules
know when two such lines cannot both be true. They look for clear cases only (another book, a sister
after "I'm an only child") and let everything else pass.
"""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass

WORDS_MAX = 160
KEEP = {"reading": 1, "work": 1, "home": 2, "family": 4, "likes": 6}  # facts per topic
FORGET_AFTER_S = {"reading": 3 * 86_400.0}  # people finish books

SENTENCE = re.compile(r"(?<=[.!?]) +")


@dataclass
class Fact:
    topic: str
    words: str
    asked: str = ""  # the question it answered
    at: float = 0.0


def plain(text: str) -> str:
    """Lower case, straight apostrophes, no accents: "Café" and "cafe" are the same place."""
    text = unicodedata.normalize("NFKD", text.replace("\u2019", "'"))
    return "".join(c for c in text if not unicodedata.combining(c)).lower()


def _has(pattern: str, text: str) -> bool:
    return bool(re.search(pattern, text))


# --- family ------------------------------------------------------------------------------------

_SIBLING = r"(?:sister|brother)"
_CHILD = r"(?:son|daughter)"
_RELATIVE = (
    rf"(?:{_SIBLING}|{_CHILD}|mother|mum|mom|father|dad|wife|husband|cousin|aunt|uncle|niece"
    r"|nephew|grandmother|grandfather|grandma|grandpa)"
)
_KIN = rf"(?:{_RELATIVE}s?|family|siblings?|relatives|parents|kids|children)"
_NO_KIN = re.compile(
    rf"\b(?:don't|do not|haven't|have not|never) (?:really |actually )?(?:have|got|had)\b"
    rf"[^.;]{{0,20}}?\b({_KIN})\b|\bno ({_KIN})\b|\b(only child)\b"
)
_MY_KIN = re.compile(
    rf"\b(?:my|i have|i've got|i do have|have an?|(?:just|only) (?:one|two|an?)"
    rf"|an? (?:older|elder|big|younger|little|twin))\b(?: [\w-]+){{0,3}}? ({_KIN})\b"
)
_FAR = r"\b(?:far|abroad|away|back home|another|other|overseas)\b"
_OLDER, _YOUNGER = r"\b(?:older|elder|big)\b", r"\b(?:younger|little|baby|kid)\b"


def _covers(none: str, relative: str) -> bool:
    if none.startswith(("family", "relatives")):
        return True
    if none.startswith(("sibling", "only child")):
        return _has(rf"^{_SIBLING}", relative)
    if none.startswith(("kids", "children")):
        return _has(rf"^{_CHILD}", relative)
    return none.rstrip("s") == relative


def _family(words: str, asked: str) -> tuple[set[str], set[str]]:
    """(kinds of relatives they say they have none of, relatives they say they have)"""
    text = plain(words)
    none = {next(g for g in m if g) for m in _NO_KIN.findall(text)}
    have = {m.rstrip("s") for m in _MY_KIN.findall(_NO_KIN.sub(" ", text))}
    if not none and not have and _has(r"^(?:no|nope|nah)\b", text):
        none = set(re.findall(rf"\b{_KIN}\b", plain(asked)))
    return none, {h for h in have if _has(rf"^{_RELATIVE}$", h)}


def _named(words: str) -> dict[str, str]:
    """Relatives by name: {"Nora": "sister"}."""
    found = re.findall(
        rf"\b[Mm]y (?:[\w-]+ )?({_RELATIVE}),? (?:named |called |is called )?([A-Z][a-z]+)", words
    )
    return {name: kin for kin, name in found}


def _family_clash(new: str, asked: str, old: Fact) -> bool:
    none, have = _family(new, asked)
    none_before, had = _family(old.words, old.asked)
    if not _has(_FAR, plain(new + " " + old.words)) and (
        any(_covers(n, r) for n in none for r in had)
        or any(_covers(n, r) for n in none_before for r in have)
    ):
        return True
    a, b = plain(new), plain(old.words)
    if have & had and "other" not in a:
        for one, two in ((_OLDER, _YOUNGER), (_YOUNGER, _OLDER)):
            if _has(one, a) and _has(two, b) and not _has(two, a) and not _has(one, b):
                return True
    now, before = _named(new), _named(old.words)
    if any(name in before and before[name] != kin for name, kin in now.items()):
        return True
    same = set(now.values()) & set(before.values())
    return bool(same) and not (now.keys() & before.keys()) and "other" not in a


# --- reading -----------------------------------------------------------------------------------

_READS = (
    r"^(?:i\b|i'm\b|currently|just|still|actually|well|no|yes|not).*\b(?:re-?)?reading\b"
    r"|\bi(?:'m| am| was|'ve been)?\b[^.]*\b(?:in the middle of|halfway through|finished|finishing"
    r"|devouring)\b[^.]*\b(?:book|novel|chapter|stories|series|comic|reading)\b"
)
_READS_NOTHING = r"\b(?:not|haven't|isn't|nothing|never)\b[^.]*\breading\b|\bnot reading\b"
_NEXT_BOOK = r"\b(?:finished|done with|just started|new book|moved on|now i'm|another)\b"
_KINDS = r"newspaper|magazine|comic|biography|poetry|poems|stories|novel|cookbook"
_NO_NAME = set(
    "i i'm i've i'd i'll the a an by of and just well oh yes no it it's he she library cafe park "
    "plaza central city hall mall market town".split()
)


def _names(words: str) -> set[str]:
    """Words with a capital letter, except the first one: titles and authors."""
    tokens = re.findall(r"[^\W\d_][\w'\u2019-]*", words)[1:]
    names = {re.sub(r"'s$", "", plain(t)) for t in tokens if t[0].isupper()}
    return names - _NO_NAME


def _reading_clash(new: str, old: Fact) -> bool:
    a, b = plain(new), plain(old.words)
    if _has(_NEXT_BOOK, a):
        return False
    now, before = _names(new), _names(old.words)
    if now and before:
        return not now & before
    if _has(_READS_NOTHING, a) != _has(_READS_NOTHING, b):
        return bool(now or before)
    kinds, kinds_before = set(re.findall(_KINDS, a)), set(re.findall(_KINDS, b))
    return bool(kinds and kinds_before) and not kinds & kinds_before


# --- work --------------------------------------------------------------------------------------

_JOBS = {
    "library": r"librar\w+",
    "shop": r"book ?stores?|bookshops?|shops?|stores?|stall|market|mall",
    "cafe": r"barista|cafe|waiter|waitress|restaurant",
    "teaching": r"teacher|teaching|school|professor|lecturer|university|student",
    "health": r"nurse|doctor|hospital|vet",
    "police": r"police|officer",
    "factory": r"factory",
    "office": r"office|clerk|accountant|bank|banker",
    "transport": r"porter|warehouse|courier|driver",
    "arts": r"artist|painter|writer|author|journalist|photographer|musician",
    "maps": r"map-?maker|map maker|cartographer",
    "events": r"organi[sz]er|event planner|events",
    "food": r"baker|bakery|chef|cook",
    "technology": r"programmer|developer|engineer",
    "gardens": r"gardener|farmer|farm",
}
_ANY_JOB = "|".join(_JOBS.values())
_NO_JOB = (
    r"\b(?:between jobs|out of work|unemployed|retired|no job|don't work|don't have a job"
    r"|haven't got a job|looking for (?:a job|work))\b"
)
_WORKS = (
    r"\bi(?:'m| am)? (?:currently |just )?work(?:ing)?\b(?: \w+-?\w*){0,2}? (?:as|at|in|for)\b"
    r"|\bmy (?:job|boss|office|clients?)\b"
    rf"|\bi(?:'m| am) (?:just )?an? (?:[\w-]+ ){{0,2}}(?:{_ANY_JOB})\b|{_NO_JOB}"
)
_FOR_NOW = r"\b(?:shift|today|right now|this (?:morning|afternoon|evening))\b"  # jobs in the world


def _jobs(text: str) -> set[str]:
    return {name for name, words in _JOBS.items() if _has(rf"\b(?:{words})\b", text)}


def _work_clash(new: str, old: Fact) -> bool:
    a, b = plain(new), plain(old.words)
    if _has(_FOR_NOW, a) or _has(_FOR_NOW, b):
        return False
    none, none_before = _has(_NO_JOB, a), _has(_NO_JOB, b)
    now, before = _jobs(a), _jobs(b)
    if none != none_before:
        return bool(before if none else now)
    return bool(now and before) and not now & before


# --- home and likes ----------------------------------------------------------------------------

_LIVES = (
    r"\bi(?:'ve| have)?(?: just| always| only)? (?:live|lived|moved|grew up|come from)\b"
    r"|\bi(?:'m| am) from\b|\bi was born\b|\bmy (?:flat|apartment|place|house|home) is\b"
)
_MOVED = r"\b(?:moved here|new here|new in town)\b"
_ALWAYS = r"\b(?:all my life|always lived here|born here|grew up here|grew up in this)\b"
_FLAT, _HOUSE = r"\b(?:flat|apartment|studio)\b", r"\b(?:house|cottage|houseboat|villa)\b"


def _home_clash(new: str, old: Fact) -> bool:
    a, b = plain(new), plain(old.words)
    for one, two in ((_MOVED, _ALWAYS), (_FLAT, _HOUSE)):
        if (_has(one, a) and _has(two, b)) or (_has(two, a) and _has(one, b)):
            return True
    town = r"\blive in ([A-Z]\w+(?: [A-Z]\w+)*)"
    now, before = re.search(town, new), re.search(town, old.words)
    return bool(now and before and now[1] != before[1])


_DISLIKES = r"\b(?:hate|can't stand|don't (?:really )?like|allergic|not a (?:big )?fan)\b"
_LIKES = (
    r"\bi (?:really |just |absolutely |do |also )?(?:love|like|adore|enjoy|hate|prefer)\b"
    rf"|\bfavou?rite\b|\bbig fan of\b|{_DISLIKES}"
)
_FAVOURITE = r"\bfavou?rite (\w+)"
_NOT_A_THING = set(
    "love like adore enjoy hate prefer stand favourite favorite really with that this your youre "
    "good nice great every time thing things lots kind honest always would cant dont just "
    "absolutely have been from what when they them then there here some very much more most well "
    "also about allergic because especially simple".split()
)


def _things(text: str) -> set[str]:
    words = re.findall(r"[a-z]+", plain(text).replace("'", ""))
    return {w for w in words if (len(w) >= 4 or w == "tea") and w not in _NOT_A_THING}


def _likes_clash(new: str, asked: str, old: Fact) -> bool:
    a, b = plain(new), plain(old.words)
    now, before = _things(new), _things(old.words)
    if _has(_DISLIKES, a) != _has(_DISLIKES, b):
        return bool(now & before)
    kind = re.search(_FAVOURITE, a) or re.search(_FAVOURITE, plain(asked))
    kind_before = re.search(_FAVOURITE, b) or re.search(_FAVOURITE, plain(old.asked))
    if not (kind and kind_before and kind[1] == kind_before[1]):
        return False
    return bool(now and before) and not now & before


# --- all together ------------------------------------------------------------------------------

_ASKS = {
    "reading": r"\bread(?:ing)?\b|\bbook\b",
    "family": rf"\b{_KIN}\b",
    "home": r"\bwhere\b.*\b(?:live|from)\b|\blive (?:here|around|near)",
    "work": r"\bwork\b|\bjob\b|\bfor a living\b",
    "likes": r"\bfavou?rite\b",
}


def _topic(sentence: str) -> str | None:
    text = plain(sentence)
    if _MY_KIN.search(text) or (_NO_KIN.search(text)):
        return "family"
    for topic, pattern in (("work", _WORKS), ("home", _LIVES), ("likes", _LIKES)):
        if _has(pattern, text):
            return topic
    return "reading" if _has(_READS, text) else None


def _asked_about(line: str) -> tuple[str | None, str]:
    """What the last question in this line is about, and the question."""
    questions = [s for s in SENTENCE.split(line.strip()) if s.endswith("?")]
    last = questions[-1] if questions else ""
    about = [t for t, pattern in _ASKS.items() if _has(pattern, plain(last))]
    # "do you ...", "what is your ...": about you, not "shall I read to you?"
    return (about[0] if about and _has(r"\byou(?:r|'re)?\b", plain(last)) else None), last


def claims(text: str, question: str, now: float) -> list[Fact]:
    """What the speaker says about themselves here; ``question`` is the line it answers."""
    topic_asked, asked = _asked_about(question)
    found = []
    for i, sentence in enumerate(SENTENCE.split(text.strip())):
        words, answers = sentence, i == 0 and topic_asked is not None
        if sentence.endswith("?"):  # "I'm reading Dracula, have you read it?"
            words, answers = re.split(r"[,;]| - ", sentence)[0], False
            if words == sentence:
                continue
        topic = _topic(words)
        if answers and topic in (None, "likes"):
            topic = topic_asked
            one_word = len(words.split()) == 1 and not _has(
                r"^(?:no|nope|nah|none)\b", plain(words)
            )
            if one_word or _has(
                r"^(?:sure|yes|yeah|well|hm+|oh|ha+|thanks|good question)\W*$", plain(words)
            ):
                topic = None
        if topic == "likes" and (not _things(words) or _has(r"\byou\b", plain(words))):
            topic = None  # "I love it!", "I love having you around"
        if topic:
            to = asked if answers and topic == topic_asked else ""
            found.append(Fact(topic, words.strip()[:WORDS_MAX], to, now))
    return found


def _clash(new: Fact, old: Fact) -> bool:
    if new.topic != old.topic:
        return False
    if new.topic == "family":
        return _family_clash(new.words, new.asked, old)
    if new.topic == "likes":
        return _likes_clash(new.words, new.asked, old)
    rule = {"reading": _reading_clash, "work": _work_clash, "home": _home_clash}[new.topic]
    return rule(new.words, old)


def fresh(known: list[Fact], now: float) -> list[Fact]:
    return [f for f in known if now - f.at < FORGET_AFTER_S.get(f.topic, float("inf"))]


def contradicts(text: str, question: str, known: list[Fact], now: float) -> Fact | None:
    """The known fact that cannot be true together with these words."""
    for claim in claims(text, question, now):
        for fact in fresh(known, now):
            if _clash(claim, fact):
                return fact
    return None


def borrowed(text: str, own: list[Fact], theirs: list[Fact]) -> Fact | None:
    """ "My sister Nora", said by someone whose friend has just told them about *their* sister."""
    mine = {name for f in own for name in _named(f.words)}
    said = {name: kin for name, kin in _named(text).items() if name not in mine}
    return next((f for f in theirs if said.items() & _named(f.words).items()), None)


def _detail(fact: Fact) -> bool:
    text = plain(fact.words)
    if fact.topic == "reading":
        return bool(_names(fact.words)) or _has(_KINDS, text)
    return bool(_jobs(text)) or _has(_NO_JOB, text)


def remember(known: list[Fact], new: list[Fact]) -> list[Fact]:
    """The first words on a matter stay, unless they said nothing much or the matter has changed."""
    for fact in new:
        known = fresh(known, fact.at)
        changed = fact.topic == "reading" and _has(_NEXT_BOOK, plain(fact.words))
        if changed and _detail(fact):
            known = [f for f in known if f.topic != "reading"]
        known = [f for f in known if not _clash(fact, f)]
        same = [f for f in known if f.topic == fact.topic]
        if any(_things(fact.words) <= _things(f.words) for f in same):
            continue
        if KEEP[fact.topic] == 1 and same:
            if _detail(same[0]) or not _detail(fact):
                continue
            known = [f for f in known if f is not same[0]]
        elif len(same) >= KEEP[fact.topic]:
            known = [f for f in known if f is not same[0]]
        known = [*known, fact]
    return known


def told(facts: list[Fact]) -> list[str]:
    """For the model: the words themselves."""
    return [f'asked "{f.asked}": "{f.words}"' if f.asked else f'"{f.words}"' for f in facts]
