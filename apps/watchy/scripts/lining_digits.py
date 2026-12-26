"""Rewrites a font so its plain digits are its lining ones, all one height.

Alegreya Sans's digits rise and hang like lowercase unless a program asks for
its `lnum` feature, which Adafruit's converter can't. Run by scripts/fonts.sh.
"""

import sys

from fontTools.ttLib import TTFont

source, target = sys.argv[1:]
font = TTFont(source)
gsub = font["GSUB"].table
lookups = {
    index
    for record in gsub.FeatureList.FeatureRecord
    if record.FeatureTag == "lnum"
    for index in record.Feature.LookupListIndex
}
lining = {}
for index in lookups:
    for subtable in gsub.LookupList.Lookup[index].SubTable:
        lining.update(getattr(subtable, "ExtSubTable", subtable).mapping)
# Worked out before any is changed, as the font's tables can share one map.
plain = font.getBestCmap()
digits = {digit: lining[plain[digit]] for digit in range(ord("0"), ord("9") + 1)}
for table in font["cmap"].tables:
    if table.isUnicode():
        table.cmap.update(digits)
font.save(target)
