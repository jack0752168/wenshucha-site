# Isolated OAuth endpoint; existing /mcp clients keep their original route.
location = /.well-known/oauth-protected-resource {
    proxy_pass http://127.0.0.1:18320;
    proxy_cache off;
}
location = /.well-known/oauth-protected-resource/chatgpt/mcp {
    proxy_pass http://127.0.0.1:18320;
    proxy_cache off;
}
location = /.well-known/oauth-authorization-server {
    proxy_pass http://127.0.0.1:18320;
    proxy_cache off;
}
location ^~ /oauth/ {
    proxy_pass http://127.0.0.1:18320;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_cache off;
    proxy_buffering off;
    proxy_read_timeout 25s;
    client_max_body_size 64k;
}
location = /chatgpt/mcp {
    proxy_pass http://127.0.0.1:18320;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Real-IP $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_cache off;
    proxy_buffering off;
    proxy_read_timeout 60s;
    client_max_body_size 2m;
}
