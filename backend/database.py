from pathlib import Path
from sqlmodel import SQLModel, Field, Session, create_engine
from typing import Optional

BASE_DIR = Path(__file__).parent
DB_DIR = BASE_DIR / "database"
DB_DIR.mkdir(exist_ok=True)

DATABASE_URL = f"sqlite:///{DB_DIR / 'JoeRoom.db'}"

engine = create_engine(DATABASE_URL, echo=False)


class SettingsDB(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    committee_pin: str
    setup_completed: bool = False
    last_billing_export_date: Optional[str] = None
    app_version: str = "1.0.0"
    warning_balance_threshold: float = 40.0
    warning_days_threshold: int = 14
    blacklist_balance_threshold: float = 100.0
    blacklist_days_threshold: int = 28


def create_db_and_tables():
    SQLModel.metadata.create_all(engine)


def get_session():
    return Session(engine)