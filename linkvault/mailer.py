"""Outgoing email: Amazon SES (on AWS), any SMTP server, or the log (development)."""
from __future__ import annotations

import logging
import smtplib
import ssl
from email.message import EmailMessage
from typing import Protocol

from .config import settings

log = logging.getLogger("linkvault.mail")


class Mailer(Protocol):
    def send(self, to: str, subject: str, body: str) -> None: ...


class LogMailer:
    def __init__(self) -> None:
        self.outbox: list[tuple[str, str, str]] = []

    def send(self, to: str, subject: str, body: str) -> None:
        self.outbox.append((to, subject, body))
        log.info("email (not sent, SMTP_HOST unset) to=%s subject=%s\n%s", to, subject, body)


class SmtpMailer:
    def send(self, to: str, subject: str, body: str) -> None:
        msg = EmailMessage()
        msg["From"], msg["To"], msg["Subject"] = settings.mail_from, to, subject
        msg.set_content(body)
        with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=15) as smtp:
            if settings.smtp_starttls:
                smtp.starttls(context=ssl.create_default_context())
            if settings.smtp_user:
                smtp.login(settings.smtp_user, settings.smtp_password or "")
            smtp.send_message(msg)


class SesMailer:
    """Amazon SES (API, not SMTP): uses the Lambda role, no stored credentials."""

    def __init__(self) -> None:
        import boto3

        self.client = boto3.client("sesv2")

    def send(self, to: str, subject: str, body: str) -> None:
        self.client.send_email(
            FromEmailAddress=settings.mail_from, Destination={"ToAddresses": [to]},
            Content={"Simple": {"Subject": {"Data": subject}, "Body": {"Text": {"Data": body}}}})


def make_mailer() -> Mailer:
    return {"ses": SesMailer, "smtp": SmtpMailer}.get(settings.mail_provider, LogMailer)()
