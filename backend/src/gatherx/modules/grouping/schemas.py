from datetime import datetime
from typing import Annotated, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, model_validator

# An activity allows at most 100 people, so at most 50 teams of two.
MAX_TEAMS = 50


class TeamPerson(BaseModel):
    """No level and nothing that says how strong the person is (INV-29, INV-31)."""

    rsvp_id: UUID = Field(
        description="The same id as in the host's roster and attendance list, and as "
        "`viewer.rsvp.id` of the activity for the person themselves."
    )
    # `Deleted user` when `is_deleted`; clients show their own translation (ADR 0028).
    display_name: str
    is_deleted: bool
    is_organiser: bool


class Team(BaseModel):
    team_no: int = Field(description="1 for the first team. It says nothing about strength.")
    members: list[TeamPerson] = Field(
        description="Empty when everybody in the team has left since it was confirmed."
    )


class TeamList(BaseModel):
    version: int = Field(description="Send it back when confirming; 0 before the first time.")
    confirmed_at: datetime | None
    teams: list[Team] | None = Field(
        description="Null until the host has confirmed teams, while teams are turned off and "
        "after the activity is cancelled."
    )
    without_team: list[TeamPerson] | None = Field(
        description="For the host: the people with a confirmed seat who are in no confirmed team, "
        "so everybody before the first time. Its length is how many still need a team. Null for "
        "anyone else, while teams are turned off and after the activity is cancelled."
    )
    roster_token: str | None = Field(
        description="For the host: stands for the people with a confirmed seat. Send it back when "
        "confirming. Null whenever `without_team` is."
    )
    can_edit: bool = Field(
        description="Whether the caller can suggest and confirm teams now. Not while there is a "
        "result."
    )
    # The factories keep these two optional in the generated types, so that clients written before
    # results still compile. They are always sent.
    places: list[int] | None = Field(
        default_factory=lambda: None,
        description="The result: the place of each team, team 1 first. Teams that drew share a "
        "place and the next one is skipped, as in 1, 1, 3. Null without a result.",
    )
    can_set_result: bool = Field(
        default_factory=bool,
        description="Whether the caller can enter, change or clear the result now.",
    )


class SuggestTeams(BaseModel):
    model_config = ConfigDict(extra="forbid")
    team_count: Annotated[int, Field(strict=True, ge=2, le=MAX_TEAMS)]


class TeamSuggestion(BaseModel):
    """Not stored, and seen by the host only. The order of teams and people is random."""

    teams: list[Team]
    roster_token: str = Field(description="Send this one back to confirm these teams.")


class ConfirmTeams(BaseModel):
    """Every confirmed person exactly once, by `rsvp_id`; the first list is team 1."""

    model_config = ConfigDict(extra="forbid")
    version: Annotated[int, Field(strict=True, ge=0, le=2_147_483_647)]
    roster_token: str = Field(
        min_length=1,
        max_length=64,
        description="From the answer the host's teams are based on: the teams or a suggestion.",
    )
    teams: Annotated[
        list[Annotated[list[UUID], Field(min_length=1, max_length=100)]],
        Field(min_length=2, max_length=MAX_TEAMS),
    ]

    @model_validator(mode="after")
    def validate_people(self) -> Self:
        people = [rsvp_id for team in self.teams for rsvp_id in team]
        if len(people) != len(set(people)):
            raise ValueError("A person can be in one team only")
        return self


class SetResult(BaseModel):
    """The places of the teams, or null to clear the result."""

    model_config = ConfigDict(extra="forbid")
    version: Annotated[int, Field(strict=True, ge=1, le=2_147_483_647)] = Field(
        description="The version of the teams the places are for."
    )
    places: (
        Annotated[
            list[Annotated[int, Field(strict=True, ge=1, le=MAX_TEAMS)]],
            Field(min_length=2, max_length=MAX_TEAMS),
        ]
        | None
    ) = Field(
        description="One for each team, team 1 first; 1 is the best, and teams that drew have the "
        "same. Only the order counts: 1, 1, 2 is saved as 1, 1, 3."
    )
