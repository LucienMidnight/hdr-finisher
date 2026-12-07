"""One control at a time, followed by combinations worth comparing at 100%."""

from dataclasses import dataclass, replace

from sweep import BASE, Filter


@dataclass(frozen=True)
class Setting:
    filter: Filter = BASE
    band: str = "off"
    amount: float = 0.


NLM = "bayer-nlm"
SETTINGS = {NLM: Setting()}


def add(label, *, band="off", amount=0., **changes):
    name = "nlm-" + label
    SETTINGS[name] = Setting(replace(BASE, **changes), band, amount)
    return name


AXES = {
    "strength": ("Strength", "As strength rises, less similar patches contribute more, so watch where the shadow clumps disappear and where real texture fades.", (
        add("strength-50", strength=.5), add("strength-75", strength=.75), NLM,
        add("strength-125", strength=1.25))),
    "luma-colour": ("Brightness and colour", "Lower brightness smoothing leaves more fine texture, while stronger colour smoothing can reduce mottling and soften coloured edges.", (
        add("lum25-col100", lum=.25), add("lum50-col100", lum=.5), add("lum75-col100", lum=.75),
        NLM, add("lum50-col150", lum=.5, colour=1.5))),
    "patch": ("Patch size", "Larger matching patches use more surrounding structure, so compare text edges and the texture left in the shadows.", (
        add("patch-r1", radius=1), NLM, add("patch-r3", radius=3))),
    "search": ("Search distance", "A larger search lets the filter find matches farther away, so look for smoother flat areas and check whether nearby detail changes.", (
        add("search-10", search=10), NLM, add("search-30", search=30))),
    "shadows": ("Strength by brightness", "The curves smooth the deepest shadows more and brighter tones less, so look at both the lifted shadows and the face.", (
        NLM, add("shadows-gentle", shadows="gentle"), add("shadows-strong", shadows="strong"))),
    "protection": ("Detail protection", "More protection reduces smoothing where the brightness gradient rises above the estimated noise, so check strong edges and fine texture separately.", (
        NLM, add("protect-low", protection="low"), add("protect-high", protection="high"))),
    "blend": ("Real grain blend-back", "Increasing the blend restores more of the original variation, so check whether the fine brightness grain looks natural and whether broader clumps return.", (
        NLM, add("blend-fine-15", band="fine", amount=.15), add("blend-full-15", band="full", amount=.15),
        add("blend-fine-30", band="fine", amount=.30), add("blend-full-30", band="full", amount=.30),
        add("blend-fine-50", band="fine", amount=.50))),
    "combinations": ("Combinations", "Compare the lettering and railing at native size, then check the lifted shadows for clumps and colour mottling.", (
        add("strength-75+lum50-col100+patch-r1", strength=.75, lum=.5, radius=1),
        add("lum50-col100+protect-low+blend-fine-15", lum=.5, protection="low", band="fine", amount=.15),
        add("lum50-col100+blend-fine-15", lum=.5, band="fine", amount=.15),
        add("lum50-col100+protect-low", lum=.5, protection="low"),
        add("lum50-col150+blend-fine-30", lum=.5, colour=1.5, band="fine", amount=.30),
        add("shadows-strong+lum75-col100+protect-low+blend-fine-15", shadows="strong", lum=.75,
            protection="low", band="fine", amount=.15),
        add("balanced", lum=.75, colour=1.25, protection="low", band="fine", amount=.15), NLM)),
}
