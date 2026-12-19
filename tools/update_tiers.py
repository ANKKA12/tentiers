"""Asks the TenTiers bot for the tier list and saves it in data/tiers.json. GitHub runs this on a schedule.

It sends the same marked Minecraft server ping as the mod. If the bot is offline, the last list stays.
"""
import json
import re
import socket
import struct
import sys
import urllib.request
from pathlib import Path

ADDRESS = "stalling-supply.tun.ply.gg"  # the bot's public address, with or without a port
OUTPUT = Path(__file__).resolve().parent.parent / "data" / "tiers.json"
TIER = re.compile(r"[HL]T[1-5]")
MAX_BYTES = 16 << 20


def find(address):
    """(host, port). Without a port, looks up the DNS record Minecraft itself uses."""
    host, _, port = address.partition(":")
    if port:
        return host, int(port)
    url = f"https://dns.google/resolve?name=_minecraft._tcp.{host}&type=SRV"
    with urllib.request.urlopen(url, timeout=15) as response:
        for answer in json.load(response).get("Answer", []):
            if answer["type"] == 33:
                _, _, port, target = answer["data"].split()
                return target.rstrip("."), int(port)
    return host, 25565


def varint(value):
    out = bytearray()
    while value > 0x7F:
        out.append(value & 0x7F | 0x80)
        value >>= 7
    return bytes(out + bytes([value]))


def read_varint(stream):
    value = 0
    for shift in range(0, 35, 7):
        byte = stream.read(1)[0]
        value |= (byte & 0x7F) << shift
        if not byte & 0x80:
            return value
    raise ValueError("bad reply")


def download(address):
    host, port = find(address)
    name = f"{host}\0tentiers".encode()
    handshake = b"\0" + varint(47) + varint(len(name)) + name + struct.pack(">H", port) + b"\1"
    with socket.create_connection((host, port), 15) as connection:
        connection.sendall(varint(len(handshake)) + handshake + b"\1\0")
        stream = connection.makefile("rb")
        read_varint(stream)
        packet, length = read_varint(stream), read_varint(stream)
        if packet != 0 or length > MAX_BYTES:
            raise ValueError("not a TenTiers server")
        body = stream.read(length)
    if len(body) != length:
        raise ValueError("the reply was cut off")
    return json.loads(body)


def clean(data):
    """Keeps only the fields the website shows, and only if they look right."""
    players = {}
    for uuid, player in data["players"].items():
        tiers = {str(mode): tier for mode, tier in player["tiers"].items() if TIER.fullmatch(tier)}
        if tiers and re.fullmatch(r"[0-9a-f-]{36}", uuid) and TIER.fullmatch(player["best"]):
            players[uuid] = {"name": str(player["name"])[:16], "best": player["best"],
                             "points": int(player["points"]), "tiers": tiers}
    return {"players": dict(sorted(players.items()))}


def main():
    try:
        fresh = clean(download(ADDRESS))
    except (OSError, ValueError, KeyError, TypeError, AttributeError, IndexError) as error:
        print(f"The bot didn't answer, keeping the last list: {error!r}")
        return
    text = json.dumps(fresh, indent=1, ensure_ascii=False) + "\n"
    if not OUTPUT.exists() or OUTPUT.read_text("utf-8") != text:
        OUTPUT.parent.mkdir(exist_ok=True)
        OUTPUT.write_text(text, "utf-8", newline="\n")
        print(f"Saved {len(fresh['players'])} players.")
    else:
        print("Nothing changed.")


if __name__ == "__main__":
    sys.exit(main())
