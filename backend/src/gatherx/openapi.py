import json
from pathlib import Path

from gatherx.main import app


def main() -> None:
    output = Path("docs/api/openapi.json")
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_bytes((json.dumps(app.openapi(), indent=2, sort_keys=True) + "\n").encode())


if __name__ == "__main__":
    main()
