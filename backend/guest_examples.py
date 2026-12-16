"""Shared, immutable illustrations with an independent set of six tickets per new guest."""
from functools import lru_cache
from pathlib import Path
import uuid

from .contracts import TicketFields
from .media import image_info
from .object_storage import StorageError
from .state import present_ticket
from .store import encode, now_ms

ART = Path(__file__).resolve().parents[1] / "demo" / "public" / "guide"
EXAMPLES = (
    ("海边来信", "海岸影城", "2026-10-12T19:30"),
    ("雨夜列车", "百老汇电影中心", "2026-10-05T19:30"),
    ("一张旧票", "光明电影院", "2026-10-01T19:30"),
    ("春日放映", "露天电影公园", "2026-09-28T19:30"),
    ("散场之后", "中央影城", "2026-09-20T19:30"),
    ("光影之间", "时光电影院", "2026-09-15T19:30"),
)


@lru_cache(maxsize=1)
def _artwork():
    images = []
    for index in range(1, len(EXAMPLES) + 1):
        raw = (ART / f"{index}.png").read_bytes()
        image = image_info(raw)
        images.append((raw, {"id": image["assetId"], "path": "media/" + image["filename"],
                             "mimeType": image["mimeType"], "size": image["size"],
                             "width": image["width"], "height": image["height"]}))
    return tuple(images)


def prepare_examples(storage):
    """Do object I/O before taking either the auth or the business DB lock."""
    images = _artwork()
    for raw, asset in images:
        key, size, digest, mime = asset["path"], asset["size"], asset["id"], asset["mimeType"]
        if not storage.verify(key, size, digest, mime):
            storage.put_bytes(key, raw, digest, mime)
            if not storage.verify(key, size, digest, mime):
                raise StorageError("Guest illustration could not be verified")
    return tuple(asset for _, asset in images)


def add_examples(store, db, owner, images):
    """Called only by the transaction which created this guest's user row."""
    stamp = now_ms()
    for index, ((title, cinema, showtime), asset) in enumerate(zip(EXAMPLES, images, strict=True)):
        fields = TicketFields(title=title, cinema=cinema, showtime=showtime,
                              hall=f"{index + 1} 号厅", seat=f"{index + 7} 排 8 座").model_dump()
        store.register_asset(db, asset)
        db.execute("INSERT INTO asset_grants VALUES (?,?)", (owner, asset["id"]))
        ticket_id = uuid.uuid4().hex
        created = stamp - index
        db.execute("""INSERT INTO tickets (user_id,id,fields,field_sources,original_asset_id,created_at,updated_at,operation_id)
                      VALUES (?,?,?,?,?,?,?,?)""",
                   (owner, ticket_id, encode(fields), encode({key: "migration" for key in fields}),
                    asset["id"], created, created, uuid.uuid4().hex))
        store.bump(db, owner)
        store.record_ticket_change(db, owner, present_ticket(store, db, owner, store.ticket(db, owner, ticket_id)))
