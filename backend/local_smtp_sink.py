r"""
Lightweight local SMTP development sink for testing SeatSure email verification OTPs
and password-reset links without external SMTP credentials.

Usage:
    .\.venv\Scripts\python.exe local_smtp_sink.py

Then set in backend/.env:
    SMTP_HOST=127.0.0.1
    SMTP_PORT=1025
    SMTP_USE_TLS=false
    SMTP_USE_SSL=false
"""

import asyncio
from email import policy
from email.parser import BytesParser
import os
import sys

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")


async def handle_client(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
    writer.write(b"220 localhost SeatSure Local SMTP Sink Ready\r\n")
    await writer.drain()

    mail_from = ""
    rcpt_to: list[str] = []
    in_data = False
    data_lines: list[bytes] = []

    try:
        while True:
            raw_line = await reader.readline()
            if not raw_line:
                break

            if in_data:
                if raw_line in (b".\r\n", b".\n"):
                    in_data = False
                    raw_email = b"".join(data_lines)
                    data_lines.clear()

                    msg = BytesParser(policy=policy.default).parsebytes(raw_email)
                    body = msg.get_body(preferencelist=("plain", "html"))
                    text_content = body.get_content() if body else ""

                    print("\n" + "=" * 68)
                    print("SEATSURE LOCAL SMTP MESSAGE RECEIVED")
                    print("=" * 68)
                    print(f"From    : {msg.get('From', mail_from)}")
                    print(f"To      : {msg.get('To', ', '.join(rcpt_to))}")
                    print(f"Subject : {msg.get('Subject', '(no subject)')}")
                    print("-" * 68)
                    print(text_content.strip())
                    print("=" * 68 + "\n", flush=True)

                    writer.write(b"250 OK: queued in local console\r\n")
                    await writer.drain()
                else:
                    if raw_line.startswith(b".."):
                        raw_line = raw_line[1:]
                    data_lines.append(raw_line)
                continue

            line = raw_line.decode("utf-8", errors="replace").strip()
            upper = line.upper()

            if upper.startswith("EHLO"):
                writer.write(b"250-localhost Hello\r\n250 SIZE 10485760\r\n")
            elif upper.startswith("HELO"):
                writer.write(b"250 localhost Hello\r\n")
            elif upper.startswith("MAIL FROM:"):
                mail_from = line[10:].strip()
                writer.write(b"250 OK\r\n")
            elif upper.startswith("RCPT TO:"):
                rcpt_to.append(line[8:].strip())
                writer.write(b"250 OK\r\n")
            elif upper == "DATA":
                in_data = True
                writer.write(b"354 End data with <CR><LF>.<CR><LF>\r\n")
            elif upper == "RSET":
                mail_from = ""
                rcpt_to.clear()
                writer.write(b"250 OK\r\n")
            elif upper == "NOOP":
                writer.write(b"250 OK\r\n")
            elif upper == "QUIT":
                writer.write(b"221 Bye\r\n")
                await writer.drain()
                break
            else:
                writer.write(b"250 OK\r\n")
            await writer.drain()
    finally:
        writer.close()


async def main() -> None:
    host = os.getenv("LOCAL_SMTP_HOST", "127.0.0.1")
    port = int(os.getenv("LOCAL_SMTP_PORT", "1025"))
    server = await asyncio.start_server(handle_client, host, port)
    print(f"SeatSure local SMTP sink listening on {host}:{port} ...", flush=True)
    async with server:
        await server.serve_forever()


if __name__ == "__main__":
    try:
        asyncio.run(main())
    except KeyboardInterrupt:
        print("\nStopped local SMTP sink.")
