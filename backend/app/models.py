"""Database models. SQLite locally; PostgreSQL via DATABASE_URL (Docker)."""
import os
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, create_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./fraudshield.db")
connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, expire_on_commit=False)


class Base(DeclarativeBase):
    pass


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Transaction(Base):
    __tablename__ = "transactions"
    id: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    amount: Mapped[float] = mapped_column(Float)
    hour: Mapped[int] = mapped_column(Integer)
    merchant: Mapped[str] = mapped_column(String(40))
    merchant_risk: Mapped[float] = mapped_column(Float)
    country: Mapped[str] = mapped_column(String(2))
    country_mismatch: Mapped[bool] = mapped_column(Boolean)
    new_device: Mapped[bool] = mapped_column(Boolean)
    velocity_1h: Mapped[int] = mapped_column(Integer)
    distance_km: Mapped[float] = mapped_column(Float)
    card_age_days: Mapped[int] = mapped_column(Integer)
    failed_attempts: Mapped[int] = mapped_column(Integer)
    is_international: Mapped[bool] = mapped_column(Boolean)
    card_last4: Mapped[str] = mapped_column(String(4))
    risk_score: Mapped[float] = mapped_column(Float, index=True)
    risk_level: Mapped[str] = mapped_column(String(10), index=True)  # low|medium|high
    decision: Mapped[str] = mapped_column(String(10))  # approve|review|block
    source: Mapped[str] = mapped_column(String(20), default="api")  # api|simulate|kafka|seed
    is_important: Mapped[bool] = mapped_column(Boolean, default=False, index=True)
    anomaly_reasons: Mapped[str] = mapped_column(String(500), default="")
    customer_id: Mapped[int | None] = mapped_column(ForeignKey("customers.id"), nullable=True, index=True)
    customer_name: Mapped[str] = mapped_column(String(80), default="")
    alert: Mapped["Alert | None"] = relationship(back_populates="transaction", uselist=False)

    def to_dict(self) -> dict:
        return {c.name: (getattr(self, c.name).isoformat()
                         if isinstance(getattr(self, c.name), datetime) else getattr(self, c.name))
                for c in self.__table__.columns}


class Alert(Base):
    __tablename__ = "alerts"
    id: Mapped[int] = mapped_column(primary_key=True)
    transaction_id: Mapped[int] = mapped_column(ForeignKey("transactions.id"), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    status: Mapped[str] = mapped_column(String(12), default="open", index=True)  # open|investigating|resolved|dismissed
    note: Mapped[str] = mapped_column(String(300), default="")
    transaction: Mapped[Transaction] = relationship(back_populates="alert")

    def to_dict(self) -> dict:
        d = {c.name: (getattr(self, c.name).isoformat()
                      if isinstance(getattr(self, c.name), datetime) else getattr(self, c.name))
             for c in self.__table__.columns}
        d["transaction"] = self.transaction.to_dict() if self.transaction else None
        return d


class Setting(Base):
    __tablename__ = "settings"
    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[str] = mapped_column(String(200))


class Watchlist(Base):
    __tablename__ = "watchlist"
    id: Mapped[int] = mapped_column(primary_key=True)
    kind: Mapped[str] = mapped_column(String(12), index=True)  # card | merchant
    value: Mapped[str] = mapped_column(String(60), index=True)
    reason: Mapped[str] = mapped_column(String(200), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    def to_dict(self) -> dict:
        return {c.name: (getattr(self, c.name).isoformat()
                         if isinstance(getattr(self, c.name), datetime) else getattr(self, c.name))
                for c in self.__table__.columns}


class AuditLog(Base):
    __tablename__ = "audit_log"
    id: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, index=True)
    action: Mapped[str] = mapped_column(String(40), index=True)
    detail: Mapped[str] = mapped_column(String(300), default="")

    def to_dict(self) -> dict:
        return {c.name: (getattr(self, c.name).isoformat()
                         if isinstance(getattr(self, c.name), datetime) else getattr(self, c.name))
                for c in self.__table__.columns}


class Customer(Base):
    __tablename__ = "customers"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(80), index=True)
    email: Mapped[str] = mapped_column(String(120), default="")
    phone: Mapped[str] = mapped_column(String(20), default="")
    city: Mapped[str] = mapped_column(String(60), default="")
    card_last4: Mapped[str] = mapped_column(String(4), default="")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    def to_dict(self) -> dict:
        return {c.name: (getattr(self, c.name).isoformat()
                         if isinstance(getattr(self, c.name), datetime) else getattr(self, c.name))
                for c in self.__table__.columns}
