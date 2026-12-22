from pathlib import Path

from fastapi.testclient import TestClient

from agentworld_server.app import create_app
from agentworld_server.settings import Settings


def make_settings(city: Path) -> Settings:
    return Settings(env="dev", database_url=None, city_path=city, tick_hz=100)


def test_health(tiny_city_path: Path) -> None:
    with TestClient(create_app(make_settings(tiny_city_path))) as client:
        r = client.get("/health")
        assert r.status_code == 200
        body = r.json()
        assert body["status"] == "ok"
        assert isinstance(body["tick"], int)


def test_world_map(tiny_city_path: Path) -> None:
    with TestClient(create_app(make_settings(tiny_city_path))) as client:
        body = client.get("/v1/world/map").json()
        assert {"nodes", "edges", "places", "buildings", "objects"} <= body.keys()
        assert body["places"][0]["id"] == "loc:plaza"


def test_serves_web_dist(tiny_city_path: Path, tmp_path: Path) -> None:
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("<html>agent world</html>", encoding="utf-8")
    s = make_settings(tiny_city_path)
    s.web_dist = dist
    with TestClient(create_app(s)) as client:
        assert "agent world" in client.get("/").text
        assert client.get("/health").json()["status"] == "ok"
