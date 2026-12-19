"""The badge catalogue `badges_v1` (ADR 0011), frozen for the pilot; change it by new version."""

CATALOGUE_VERSION = "badges_v1"
TOTAL_THRESHOLDS = (1, 5, 10, 25, 50)
CATEGORY_THRESHOLDS = (5, 20)


def total_codes(attended: int) -> list[str]:
    """The `attended_N` badges reached by this many verified attendances in all."""
    return [f"attended_{n}" for n in TOTAL_THRESHOLDS if attended >= n]


def category_codes(attended_in_category: int) -> list[str]:
    """The `category_N` badges reached by this many verified attendances in one category."""
    return [f"category_{n}" for n in CATEGORY_THRESHOLDS if attended_in_category >= n]
