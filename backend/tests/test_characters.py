from fastapi.testclient import TestClient


def test_create_character_minimal(client: TestClient, auth_headers: dict, campaign_id: str):
    resp = client.post(
        f"/campaigns/{campaign_id}/characters",
        json={},
        headers=auth_headers,
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["campaign_id"] == campaign_id
    assert body["level"] == 1
    assert "id" in body


def test_create_character_with_fields(client: TestClient, auth_headers: dict, campaign_id: str):
    resp = client.post(
        f"/campaigns/{campaign_id}/characters",
        json={"name": "Lyra", "char_class": "Wizard", "level": 5},
        headers=auth_headers,
    )
    assert resp.status_code == 201
    body = resp.json()
    assert body["name"] == "Lyra"
    assert body["char_class"] == "Wizard"
    assert body["level"] == 5


def test_create_character_appears_in_list(client: TestClient, auth_headers: dict, campaign_id: str):
    created = client.post(
        f"/campaigns/{campaign_id}/characters", json={"name": "Thorne"}, headers=auth_headers
    ).json()
    resp = client.get(f"/campaigns/{campaign_id}/characters", headers=auth_headers)
    assert resp.status_code == 200
    assert created["id"] in {c["id"] for c in resp.json()}


def test_create_character_campaign_not_found(client: TestClient, auth_headers: dict):
    resp = client.post(
        "/campaigns/does-not-exist/characters",
        json={},
        headers=auth_headers,
    )
    assert resp.status_code == 404
