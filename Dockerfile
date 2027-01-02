# Wizard shell: the phone and desktop Wizard UX (web/), served by nginx, with every API path passed to the
# Wizard Agent Service (its own container and app). Android/Mac native wrappers load this same surface.
FROM nginx:1.28-alpine
# Read-only registry-backed PWA manifests, supervised with nginx.
RUN apk add --no-cache python3
COPY packaging/app-install.py packaging/shell-processes.py /etc/wizard-shell/
COPY web /usr/share/nginx/wizard-ux
# Stamp each script/stylesheet link with its own file hash: no mixed releases, and a release costs only what changed.
COPY tools/stamp-assets.sh tools/stamp_assets.py /tmp/
RUN sh /tmp/stamp-assets.sh /usr/share/nginx/wizard-ux && rm /tmp/stamp-assets.sh /tmp/stamp_assets.py
# data.js / summaries.js are owner-generated (git- and docker-ignored) but index.html and desktop.html load them.
# Ship empty placeholders so a fresh box answers JavaScript instead of an HTML 404; never overwrite a real one.
RUN for f in /usr/share/nginx/wizard-ux/data.js /usr/share/nginx/wizard-ux/summaries.js; do [ -e "$f" ] || printf '// owner-generated at runtime; empty on a fresh box\n' > "$f"; done
COPY packaging/nginx.conf.template packaging/static.conf packaging/look-static.conf packaging/proxy.conf packaging/proxy-mcp.conf /etc/wizard-shell/
# Settings › About names the commit this shell was built from (core/box-source.js); CI passes it (scripts/ci).
# Left out (a local build): no build.json, and About says the build carries no stamp.
ARG WIZARD_UX_COMMIT=
RUN if printf '%s' "$WIZARD_UX_COMMIT" | grep -Eqx '[0-9a-f]{40}'; then printf '{"commit":"%s"}\n' "$WIZARD_UX_COMMIT" > /usr/share/nginx/wizard-ux/build.json; fi
# The interface's version (wizard-ux#2804): core/web-update.js polls ux-version.txt to notice a new interface. Write it
# from the shipped (stamped) files, so the same commit always gives the same value and any shipped change a new one;
# owner-generated data.js/summaries.js, build.json and a dev checkout's own ux-version.txt/ux-changes.json stay out.
RUN cd /usr/share/nginx/wizard-ux && rm -f ux-changes.json && find . -type f ! -name ux-version.txt ! -name data.js ! -name summaries.js ! -name build.json | LC_ALL=C sort | xargs sha256sum | sha256sum | cut -c1-64 > ux-version.txt
COPY packaging/entrypoint.sh /usr/local/bin/wizard-shell-entrypoint
COPY packaging/health.sh /usr/local/bin/wizard-shell-health
ENV WIZARD_AGENT_SERVICE_ORIGIN=http://wizard-agent-service:8787 WIZARD_SHELL_LISTEN=8788
USER 101:101
EXPOSE 8788
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s CMD ["/bin/sh", "/usr/local/bin/wizard-shell-health"]
ENTRYPOINT ["/bin/sh", "/usr/local/bin/wizard-shell-entrypoint"]
