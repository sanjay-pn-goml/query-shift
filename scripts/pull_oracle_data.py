"""Download Oracle official customer_orders sample schema and inspect it."""

import urllib.request
from pathlib import Path
import duckdb
import re

DATA_DIR = Path("data_raw")
DATA_DIR.mkdir(exist_ok=True)

CO_CREATE_URL = "https://raw.githubusercontent.com/oracle-samples/db-sample-schemas/master/customer_orders/co_create.sql"
CO_POPULATE_URL = "https://raw.githubusercontent.com/oracle-samples/db-sample-schemas/master/customer_orders/co_populate.sql"

def download_file(url: str, dest: Path) -> None:
    if not dest.exists():
        print(f"Downloading {dest.name} from {url}...")
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req) as resp:
            dest.write_bytes(resp.read())
        print(f"Saved {dest.name} ({dest.stat().st_size / 1024:.1f} KB)")
    else:
        print(f"{dest.name} already exists.")

def main():
    co_create_file = DATA_DIR / "co_create.sql"
    co_populate_file = DATA_DIR / "co_populate.sql"

    download_file(CO_CREATE_URL, co_create_file)
    download_file(CO_POPULATE_URL, co_populate_file)

    print("\nFiles downloaded successfully. Inspecting content...")

if __name__ == "__main__":
    main()
