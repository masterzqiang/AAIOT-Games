# Include inside the HTTPS server block for your API domain.
location ^~ /aaiot/ {
    if ($scheme != https) { return 403; }
    client_max_body_size 128k;
    proxy_pass http://127.0.0.1:18766;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header Authorization $http_authorization;
    proxy_set_header Connection "";
    proxy_connect_timeout 3s;
    proxy_read_timeout 22s;
    proxy_send_timeout 22s;
    proxy_next_upstream off;
    proxy_cache off;
    access_log off;
}
