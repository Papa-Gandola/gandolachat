"""Имена героев Dota 2 по id OpenDota — для подсказки «на каких героях уже
сыграл» у заданий Гандолиума (хозяин 18.12). Статический список: новые
герои появляются пару раз в год, незнакомый id показываем как «#id»."""

HERO_NAMES: dict[int, str] = {
    1: "Anti-Mage", 2: "Axe", 3: "Bane", 4: "Bloodseeker", 5: "Crystal Maiden", 6: "Drow Ranger",
    7: "Earthshaker", 8: "Juggernaut", 9: "Mirana", 10: "Morphling", 11: "Shadow Fiend",
    12: "Phantom Lancer", 13: "Puck", 14: "Pudge", 15: "Razor", 16: "Sand King", 17: "Storm Spirit",
    18: "Sven", 19: "Tiny", 20: "Vengeful Spirit", 21: "Windranger", 22: "Zeus", 23: "Kunkka",
    25: "Lina", 26: "Lion", 27: "Shadow Shaman", 28: "Slardar", 29: "Tidehunter", 30: "Witch Doctor",
    31: "Lich", 32: "Riki", 33: "Enigma", 34: "Tinker", 35: "Sniper", 36: "Necrophos", 37: "Warlock",
    38: "Beastmaster", 39: "Queen of Pain", 40: "Venomancer", 41: "Faceless Void", 42: "Wraith King",
    43: "Death Prophet", 44: "Phantom Assassin", 45: "Pugna", 46: "Templar Assassin", 47: "Viper",
    48: "Luna", 49: "Dragon Knight", 50: "Dazzle", 51: "Clockwerk", 52: "Leshrac", 53: "Nature's Prophet",
    54: "Lifestealer", 55: "Dark Seer", 56: "Clinkz", 57: "Omniknight", 58: "Enchantress", 59: "Huskar",
    60: "Night Stalker", 61: "Broodmother", 62: "Bounty Hunter", 63: "Weaver", 64: "Jakiro", 65: "Batrider",
    66: "Chen", 67: "Spectre", 68: "Ancient Apparition", 69: "Doom", 70: "Ursa", 71: "Spirit Breaker",
    72: "Gyrocopter", 73: "Alchemist", 74: "Invoker", 75: "Silencer", 76: "Outworld Destroyer", 77: "Lycan",
    78: "Brewmaster", 79: "Shadow Demon", 80: "Lone Druid", 81: "Chaos Knight", 82: "Meepo",
    83: "Treant Protector", 84: "Ogre Magi", 85: "Undying", 86: "Rubick", 87: "Disruptor", 88: "Nyx Assassin",
    89: "Naga Siren", 90: "Keeper of the Light", 91: "Io", 92: "Visage", 93: "Slark", 94: "Medusa",
    95: "Troll Warlord", 96: "Centaur Warrunner", 97: "Magnus", 98: "Timbersaw", 99: "Bristleback",
    100: "Tusk", 101: "Skywrath Mage", 102: "Abaddon", 103: "Elder Titan", 104: "Legion Commander",
    105: "Techies", 106: "Ember Spirit", 107: "Earth Spirit", 108: "Underlord", 109: "Terrorblade",
    110: "Phoenix", 111: "Oracle", 112: "Winter Wyvern", 113: "Arc Warden", 114: "Monkey King",
    119: "Dark Willow", 120: "Pangolier", 121: "Grimstroke", 123: "Hoodwink", 126: "Void Spirit",
    128: "Snapfire", 129: "Mars", 131: "Ringmaster", 135: "Dawnbreaker", 136: "Marci", 137: "Primal Beast",
    138: "Muerta", 145: "Kez",
}


def hero_name(hero_id: int) -> str:
    return HERO_NAMES.get(int(hero_id or 0), f"#{hero_id}")


def hero_detail(rows, pool=None) -> dict:
    """Срез задания по героям: `played` — герои из `rows` (катки, которые
    задание считает) с числом игр и побед, `pool` — все герои пула задания
    (если задание про конкретных героев), отсортированы по имени."""
    agg: dict[int, dict] = {}
    for r in rows:
        hid = int(getattr(r, "hero_id", 0) or 0)
        if not hid:
            continue
        a = agg.setdefault(hid, {"id": hid, "name": hero_name(hid), "games": 0, "wins": 0})
        a["games"] += 1
        if getattr(r, "is_win", False):
            a["wins"] += 1
    played = sorted(agg.values(), key=lambda a: (-a["wins"], -a["games"], a["name"]))
    out: dict = {"played": played}
    if pool:
        out["pool"] = sorted(({"id": h, "name": hero_name(h)} for h in pool), key=lambda x: x["name"])
    return out
