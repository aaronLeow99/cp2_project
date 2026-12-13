import pytest
from pydantic import ValidationError

from gatherx.modules.activities.schemas import ActivitySearch, PriceFilter


def test_search_trims_q_and_accepts_price_and_area() -> None:
    search = ActivitySearch.model_validate(
        {"q": "  doubles  ", "price": "free", "area_id": "0003d90e-9ee3-4d13-8598-ab5c222cb12b"}
    )

    assert search.q == "doubles"
    assert search.price is PriceFilter.FREE


@pytest.mark.parametrize(
    "params", [{"q": "a"}, {"q": "   "}, {"q": "x" * 81}, {"price": "cheap"}, {"area_id": "pj"}]
)
def test_search_rejects_bad_filters(params: dict[str, str]) -> None:
    with pytest.raises(ValidationError):
        ActivitySearch.model_validate(params)
