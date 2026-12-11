"""Contract validation: area-indexed topology, limits, finite inputs."""
import math

import pytest
from pydantic import ValidationError

from app.scenarios import PRESET_A, PRESET_C
from app.schemas import Area, Scenario, Unit


def _unit(i, area="a1"):
    return Unit(id=f"g{i}", name=f"U{i}", area_id=area, rating_mva=100, p_max_mw=100, p0_mw=50,
                R_pu_own=0.05, H_s=5, Tg_s=0.2, Tt_s=0.5)


def _sc(units, areas=None, **kw):
    return Scenario(id="t", title="t", module="fundamentals", source="test", base_mva=100,
                    areas=areas or [Area(id="a1", name="A", D_pu=1, load0_mw=50)], units=units, **kw)


def test_six_units_allowed():
    assert len(_sc([_unit(i) for i in range(6)]).units) == 6


def test_seven_units_rejected():
    with pytest.raises(ValidationError):
        _sc([_unit(i) for i in range(7)])


def test_nan_rejected():
    with pytest.raises(ValidationError):
        Unit(id="g", name="g", area_id="a1", rating_mva=100, p_max_mw=100, p0_mw=50,
             R_pu_own=math.nan, H_s=5, Tg_s=0.2, Tt_s=0.5)


def test_dispatch_above_capability_rejected():
    with pytest.raises(ValidationError):
        Unit(id="g", name="g", area_id="a1", rating_mva=100, p_max_mw=100, p0_mw=150,
             R_pu_own=0.05, H_s=5, Tg_s=0.2, Tt_s=0.5)


def test_unknown_area_rejected():
    with pytest.raises(ValidationError):
        _sc([_unit(1, area="zz")])


def test_fundamentals_cannot_be_two_area():
    data = PRESET_C.model_dump()
    data["module"] = "fundamentals"
    with pytest.raises(ValidationError):
        Scenario(**data)


def test_two_areas_need_tie_line():
    data = PRESET_C.model_dump()
    data["tie_lines"] = []
    with pytest.raises(ValidationError):
        Scenario(**data)


def test_tie_line_convention_unverified_by_default():
    assert PRESET_C.tie_lines[0].verified is False  # AMB-12 stays open


def test_extra_fields_forbidden():
    data = PRESET_A.model_dump()
    data["mystery"] = 1
    with pytest.raises(ValidationError):
        Scenario(**data)
