def test_metrics_uses_prometheus_format(client):
    response = client.get("/metrics")

    assert response.status_code == 200
    assert response.headers["content-type"].startswith("text/plain")
    assert "# TYPE http_requests_total counter" in response.text


def test_requests_and_latency_are_recorded(client):
    client.get("/")
    client.get("/")

    body = client.get("/metrics").text

    assert 'http_requests_total{method="GET",path="/",status="200"} 2.0' in body
    assert 'http_request_duration_seconds_count{method="GET",path="/"} 2.0' in body
    assert 'http_request_duration_seconds_bucket{le="0.1",method="GET",path="/"}' in body


def test_unhandled_exception_counts_as_error(app, client):
    @app.get("/boom")
    async def boom():
        raise RuntimeError("boom")

    assert client.get("/boom").status_code == 500

    body = client.get("/metrics").text
    assert 'http_requests_total{method="GET",path="/boom",status="500"} 1.0' in body
    assert 'http_request_errors_total{method="GET",path="/boom"} 1.0' in body


def test_client_input_cannot_create_new_series(client):
    client.get("/random-1")
    client.get("/random-2")
    client.request("MADEUP", "/random-3")

    body = client.get("/metrics").text

    assert 'http_requests_total{method="GET",path="unmatched",status="404"} 2.0' in body
    assert 'http_requests_total{method="OTHER",path="unmatched",status="404"} 1.0' in body
    assert "random-" not in body
    assert "MADEUP" not in body
