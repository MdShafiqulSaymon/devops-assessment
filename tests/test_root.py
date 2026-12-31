def test_root_returns_expected_payload(client):
    response = client.get("/")

    assert response.status_code == 200
    assert response.json() == {
        "message": "Hello from DevOps Task!",
        "status": "running",
        "version": "1.2.3",
    }
