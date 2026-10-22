"""Confirm that the organizer-provided OpenAI credentials work."""

from __future__ import annotations

import os

from dotenv import load_dotenv
from openai import OpenAI


def main() -> None:
    load_dotenv()
    model = os.getenv("OPENAI_MODEL")
    if not os.getenv("OPENAI_API_KEY") or not model:
        raise SystemExit("Set OPENAI_API_KEY and OPENAI_MODEL in .env first.")

    response = OpenAI().responses.create(
        model=model,
        input="Reply with exactly: QueryShift API ready",
        max_output_tokens=20,
    )
    print(response.output_text)


if __name__ == "__main__":
    main()
