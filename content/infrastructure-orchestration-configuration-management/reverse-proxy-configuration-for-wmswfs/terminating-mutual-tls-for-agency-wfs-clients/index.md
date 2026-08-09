---
title: "Terminating Mutual TLS for Agency WFS Clients"
pageTitle: "Terminating Mutual TLS for Agency WFS Clients"
description: "Give partner organisations a certificate-based identity at the proxy, map it to a tenant, and keep the whole thing working when their certificates expire — which they will."
slug: "terminating-mutual-tls-for-agency-wfs-clients"
type: "article"
breadcrumb: "Mutual TLS for WFS Clients"
datePublished: "2026-08-09"
dateModified: "2026-08-09"
---
# Terminating Mutual TLS for Agency WFS Clients

This guide adds certificate-based client authentication for partner organisations consuming WFS, terminated at the proxy and mapped to the same tenant identity the rest of the portal uses. It belongs to [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/), within the [Infrastructure Orchestration & Configuration Management](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/) framework.

## Prerequisites

- A hardened TLS termination point, per [hardening TLS termination for OGC endpoints](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/hardening-tls-termination-for-ogc-endpoints/).
- A certificate authority for issuing client certificates, or the partner's own CA to trust.
- A tenant model to map certificates onto, per [implementing RBAC for multi-tenant GIS portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/).
- A separate hostname for the mutual-TLS endpoint, so browser traffic is unaffected.

## When mutual TLS is the right answer

Client certificates are a heavyweight mechanism and they suit one situation particularly well: a small number of long-lived, machine-to-machine integrations between organisations, where the consuming system cannot participate in an interactive login and the relationship is formal enough to justify certificate management.

<svg viewBox="0 0 790 240" role="img" aria-label="Three client-authentication mechanisms compared. An API key is simple to issue and rotate and is a bearer secret that can be copied. A token from an identity provider carries claims and expiry but requires the client to participate in a flow. A client certificate proves possession of a private key, suits machine-to-machine integrations, and brings certificate lifecycle management that somebody must own. Mutual TLS suits a small number of formal partner integrations." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Three ways a partner system can prove who it is</title>
  <desc>API key, identity-provider token and client certificate, compared by what they prove, what they demand of the client, and what they demand of you.</desc>
  <rect x="0" y="0" width="790" height="240" fill="var(--surface,#fff)"/>
  <text x="20" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">MECHANISM</text>
  <text x="230" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">PROVES</text>
  <text x="450" y="24" font-size="11.5" font-weight="700" fill="currentColor" opacity="0.85">COSTS</text>
  <line x1="16" y1="34" x2="774" y2="34" stroke="currentColor" stroke-width="1.2" opacity="0.4"/>
  <rect x="16" y="42" width="758" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="66" font-size="12" font-weight="700" fill="currentColor">API key</text>
  <text x="24" y="86" font-size="10.5" fill="currentColor" opacity="0.8">a shared secret</text>
  <text x="230" y="76" font-size="11" fill="currentColor" opacity="0.88">possession of a copyable string</text>
  <text x="450" y="76" font-size="11" fill="currentColor" opacity="0.88">trivial for both sides; easy to leak</text>
  <rect x="16" y="102" width="758" height="52" rx="7" fill="none" stroke="currentColor" stroke-width="1.3" opacity="0.4"/>
  <text x="24" y="126" font-size="12" font-weight="700" fill="currentColor">identity token</text>
  <text x="24" y="146" font-size="10.5" fill="currentColor" opacity="0.8">OIDC client credentials</text>
  <text x="230" y="136" font-size="11" fill="currentColor" opacity="0.88">an identity, with claims and expiry</text>
  <text x="450" y="136" font-size="11" fill="currentColor" opacity="0.88">the client must implement a flow</text>
  <rect x="16" y="162" width="758" height="60" rx="7" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="16" y="162" width="758" height="60" rx="7" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="24" y="186" font-size="12" font-weight="700" fill="currentColor">client certificate</text>
  <text x="24" y="206" font-size="10.5" fill="currentColor" opacity="0.8">mutual TLS</text>
  <text x="230" y="192" font-size="11" fill="currentColor" opacity="0.88">possession of a private key</text>
  <text x="450" y="186" font-size="11" fill="currentColor" opacity="0.88">certificate lifecycle, on both sides —</text>
  <text x="450" y="206" font-size="11" fill="currentColor" opacity="0.88">and somebody must own the expiry</text>
</svg>

## Step-by-step implementation

### 1. Use a separate hostname

Requiring a client certificate on the main hostname breaks every browser and every ordinary client. Give the mutual-TLS endpoint its own name so the requirement applies only where it belongs.

```nginx
server {
    listen 443 ssl;
    server_name partners.portal.example.gov;

    ssl_certificate     /etc/ssl/portal/partners-fullchain.pem;
    ssl_certificate_key /etc/ssl/portal/partners-privkey.pem;

    # Require a client certificate signed by a CA we trust for this purpose.
    ssl_client_certificate /etc/ssl/partners/trusted-cas.pem;
    ssl_verify_client on;
    ssl_verify_depth 2;

    # Revocation must be checked, or a withdrawn certificate keeps working.
    ssl_crl /etc/ssl/partners/revoked.crl;

    location /geoserver/wfs {
        proxy_pass http://geoserver_backend;
    }
}
```

### 2. Map the certificate to a tenant

The certificate proves who connected; the portal needs to know which tenant that is. Map explicitly from a stable field, and refuse anything unmapped rather than defaulting.

```nginx
# Map the client certificate's subject DN to a tenant. Explicit, and no default.
map $ssl_client_s_dn $partner_tenant {
    default                                              "";
    "CN=highways-integration,O=County Highways,C=GB"      "tenant-highways";
    "CN=planning-etl,O=District Planning,C=GB"            "tenant-planning";
}

server {
    # ... TLS configuration from step 1

    location /geoserver/wfs {
        # An unmapped but validly signed certificate must not be treated as a tenant.
        if ($partner_tenant = "") { return 403 '{"error":"certificate_not_mapped"}'; }

        proxy_set_header X-Tenant-Id      $partner_tenant;
        proxy_set_header X-Client-Serial  $ssl_client_serial;
        # Never let a caller supply these themselves.
        proxy_set_header X-Forwarded-Client-Cert "";

        proxy_pass http://geoserver_backend;
    }
}
```

Mapping on the subject DN rather than on the certificate fingerprint is deliberate: a renewal keeps the DN and changes the fingerprint, so a fingerprint map turns every routine renewal into an outage requiring a configuration change on your side.

### 3. Log the identity, including the serial

```nginx
log_format mtls '$remote_addr $partner_tenant "$ssl_client_s_dn" '
                'serial=$ssl_client_serial verify=$ssl_client_verify '
                'expires="$ssl_client_v_end" $status "$request"';

access_log /var/log/nginx/partners.log mtls;
```

The serial and expiry in the log are what make a support question answerable: which certificate was this, and was it the one we think they are using.

## Expiry is the operational problem, not authentication

Client certificates work reliably and expire silently. The partner's certificate is managed by the partner, often by somebody who has left, and the first indication of an expiry is usually a nightly integration that stops without anybody on either side noticing for days.

<svg viewBox="14 48 746 189" role="img" aria-label="A timeline of a partner certificate approaching expiry, with three notification points. At sixty days a scheduled report lists upcoming expiries to the platform team. At thirty days the named partner contact is notified directly. At seven days the notification escalates and the integration is flagged as at risk. Without these, the expiry surfaces as a failed nightly job discovered days later." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:746px;display:block;margin:1.5rem auto;">
  <title>Three notifications before a partner certificate expires</title>
  <desc>A countdown to expiry with notification points at sixty, thirty and seven days, and the failure mode if none exist.</desc>
  <rect x="14" y="48" width="746" height="189" fill="var(--surface,#fff)"/>
  <line x1="30" y1="96" x2="740" y2="96" stroke="currentColor" stroke-width="2" opacity="0.55"/>
  <circle cx="120" cy="96" r="7" fill="var(--accent,#0d9488)" opacity="0.6"/>
  <text x="120" y="76" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">60 days</text>
  <text x="120" y="126" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">internal report lists it</text>
  <circle cx="360" cy="96" r="7" fill="var(--accent,#0d9488)" opacity="0.75"/>
  <text x="360" y="76" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">30 days</text>
  <text x="360" y="126" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">named partner contact told</text>
  <circle cx="600" cy="96" r="7" fill="var(--accent,#0d9488)" opacity="0.9"/>
  <text x="600" y="76" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">7 days</text>
  <text x="600" y="126" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">escalated, integration at risk</text>
  <text x="726" y="76" text-anchor="middle" font-size="11" font-weight="700" fill="currentColor">expiry</text>
  <text x="30" y="176" font-size="11.5" font-weight="700" fill="currentColor">Without these notifications</text>
  <text x="30" y="198" font-size="11" fill="currentColor" opacity="0.85">The certificate expires, the nightly integration fails with a handshake error into a log nobody reads, and the</text>
  <text x="30" y="218" font-size="11" fill="currentColor" opacity="0.85">problem surfaces days later as &#8220;the data has not updated&#8221; — from a third party, not from monitoring.</text>
</svg>

```bash
# A scheduled check over the trusted client certificates, from the mapping file
# rather than from memory. Alerts at the three points above.
for CERT in /etc/ssl/partners/clients/*.pem; do
  END=$(openssl x509 -in "$CERT" -noout -enddate | cut -d= -f2)
  DAYS=$(( ( $(date -d "$END" +%s) - $(date +%s) ) / 86400 ))
  CN=$(openssl x509 -in "$CERT" -noout -subject | sed 's/.*CN=\([^,]*\).*/\1/')
  case $DAYS in
    [0-7])   echo "CRITICAL $CN expires in $DAYS days" ;;
    [8-9]|[12][0-9]|30) echo "WARN $CN expires in $DAYS days" ;;
    *) [ "$DAYS" -le 60 ] && echo "INFO $CN expires in $DAYS days" ;;
  esac
done
```

## Onboarding a partner without a two-week email thread

Most of the friction in mutual TLS is not technical; it is the exchange of files and expectations between two organisations. A short, written onboarding sequence removes nearly all of it.

<svg viewBox="0 0 780 218" role="img" aria-label="A four-step partner onboarding. The partner generates a key pair and sends only a certificate signing request, never a private key. The portal issues a certificate with an agreed subject and lifetime. The mapping and tenant are added in a reviewed commit. A joint verification call confirms a real request works from the partner's own network. Each step names who does what, so neither side waits on an unstated assumption." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:780px;display:block;margin:1.5rem auto;">
  <title>Four steps, and who performs each</title>
  <desc>Signing request, issuance, mapping commit, and joint verification, with the responsible party for each.</desc>
  <defs><marker id="onb-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="780" height="218" fill="var(--surface,#fff)"/>
  <rect x="14" y="36" width="172" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="100" y="62" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">1 · partner</text>
  <text x="100" y="84" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">generates a key pair,</text>
  <text x="100" y="100" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">sends a signing request</text>
  <line x1="190" y1="76" x2="210" y2="76" stroke="currentColor" stroke-width="1.7" marker-end="url(#onb-a)" opacity="0.6"/>
  <rect x="214" y="36" width="172" height="80" rx="8" fill="var(--accent,#0d9488)" opacity="0.12"/>
  <rect x="214" y="36" width="172" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.55"/>
  <text x="300" y="62" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">2 · you issue</text>
  <text x="300" y="84" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">agreed subject and</text>
  <text x="300" y="100" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">lifetime; no key changes hands</text>
  <line x1="390" y1="76" x2="410" y2="76" stroke="currentColor" stroke-width="1.7" marker-end="url(#onb-a)" opacity="0.6"/>
  <rect x="414" y="36" width="172" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="500" y="62" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">3 · map it</text>
  <text x="500" y="84" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">subject to tenant, in a</text>
  <text x="500" y="100" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">reviewed commit</text>
  <line x1="590" y1="76" x2="610" y2="76" stroke="currentColor" stroke-width="1.7" marker-end="url(#onb-a)" opacity="0.6"/>
  <rect x="614" y="36" width="152" height="80" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="690" y="62" text-anchor="middle" font-size="11.5" font-weight="700" fill="currentColor">4 · verify</text>
  <text x="690" y="84" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">a real request from</text>
  <text x="690" y="100" text-anchor="middle" font-size="10.5" fill="currentColor" opacity="0.85">their own network</text>
  <text x="16" y="164" font-size="11" fill="currentColor" opacity="0.85">The private key never leaves the partner's environment, which removes the awkward question of how to transmit it</text>
  <text x="16" y="184" font-size="11" fill="currentColor" opacity="0.85">and the record-keeping that follows. Capture the partner's technical contact at step one — it is needed at expiry.</text>
</svg>

## Verification

```bash
# 1. A request without a certificate is refused
curl -s -o /dev/null -w '%{http_code}\n' \
  "https://partners.portal.example.gov/geoserver/wfs?service=WFS&request=GetCapabilities"
#   expect: 400 or 496 — the handshake requires a certificate

# 2. A valid, mapped certificate is accepted and carries its tenant
curl -s --cert highways.pem --key highways.key -o /dev/null -w '%{http_code}\n' \
  "https://partners.portal.example.gov/geoserver/wfs?service=WFS&version=2.0.0&request=GetCapabilities"
#   expect: 200, and X-Tenant-Id: tenant-highways in the upstream log

# 3. A valid but unmapped certificate is refused, not defaulted
curl -s --cert unmapped.pem --key unmapped.key -w '\n%{http_code}\n' \
  "https://partners.portal.example.gov/geoserver/wfs?service=WFS&request=GetCapabilities"
#   expect: 403 certificate_not_mapped

# 4. A revoked certificate stops working
openssl crl -in /etc/ssl/partners/revoked.crl -noout -text | grep -c "$REVOKED_SERIAL"
curl -s -o /dev/null -w '%{http_code}\n' --cert revoked.pem --key revoked.key \
  "https://partners.portal.example.gov/geoserver/wfs?service=WFS&request=GetCapabilities"
#   expect: rejected at the handshake

# 5. The upstream cannot be told a tenant by the caller
curl -s --cert highways.pem --key highways.key -H "X-Tenant-Id: tenant-planning" \
  -o /dev/null -w '%{http_code}\n' \
  "https://partners.portal.example.gov/geoserver/wfs?service=WFS&request=GetCapabilities"
#   expect: 200, and the upstream sees tenant-highways — the header was overwritten
```

Check 5 is the one that matters most. A proxy that forwards a caller-supplied tenant header alongside the derived one has made the whole mechanism decorative.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Browsers prompt for a certificate on the main site | Client verification enabled on the shared hostname | Use a separate hostname for the mutual-TLS endpoint |
| A partner's renewal breaks their access | Mapping keyed on fingerprint rather than subject DN | Map on the DN; treat a DN change as a deliberate re-onboarding |
| A revoked certificate still works | CRL not configured, or stale | Configure the CRL and refresh it on a schedule; alert if it is old |
| A validly signed but unknown certificate gets access | A `default` in the mapping | Refuse unmapped certificates explicitly |
| Handshake fails with an intermediate CA | `ssl_verify_depth` too shallow for the partner's chain | Raise the depth deliberately; confirm which CAs are actually trusted |
| The upstream sees the wrong tenant | Caller-supplied header forwarded | Clear inbound identity headers at the proxy before setting them |
| An integration fails days after expiry with no alert | No expiry monitoring for client certificates | Run the scheduled check; notify the partner contact, not only the platform team |

## FAQ

### Should the portal issue the certificates or accept the partner's?

Issuing them yourself is simpler to control — you set the lifetime, the naming and the revocation — and it means distributing a private key to the partner, which needs a secure channel and a record. Accepting their CA avoids that distribution and means trusting their issuance practices for everything that CA signs. For a small number of formal partners, issuing is usually the better trade.

### How long should a client certificate live?

Long enough to avoid constant renewal friction and short enough to bound an undetected compromise: one year is a common compromise for partner integrations, with the notification schedule above. Anything longer tends to outlive the person who arranged it.

### Can mutual TLS coexist with API keys and OIDC?

Yes, and it usually should. Different consumers have different capabilities: a partner ETL system with a certificate, a web map with an origin-restricted key, an internal service with a token. What matters is that all three resolve to the same tenant identity before authorisation, so the policy layer has one concept to reason about.

### Does terminating at the proxy weaken the guarantee?

It moves it. Everything behind the proxy trusts the proxy's assertion, which is why the derived headers must be set by the proxy and cleared from inbound requests. If the network behind the proxy is not trusted, extend mutual TLS inward as a separate hop rather than passing the client certificate through.

### What should happen when a partner's certificate expires anyway?

Fail clearly and tell somebody. The handshake failure is not visible to the partner's application as anything more than a connection error, so the portal side should alert on a partner whose traffic has stopped — an absence-of-traffic alert per partner is cheap and catches this, along with several other silent failures.

### Is this suitable for many small consumers?

No. The certificate lifecycle cost is per consumer and falls on both sides, so it scales badly past a handful of relationships. For a long tail of small integrations, scoped API keys are the proportionate mechanism, with mutual TLS reserved for the formal, high-volume, machine-to-machine cases.

### How should a compromised partner certificate be handled?

Revoke it, publish the updated revocation list, and confirm at the proxy that the certificate is actually refused — a revocation that the proxy has not reloaded is a policy statement rather than a control. Then issue a replacement through the normal onboarding steps rather than reusing the subject, and record the incident against the partner relationship so the next review knows it happened.

## Related

- [Hardening TLS Termination for OGC Endpoints](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/security-boundary-mapping-for-ogc-services/hardening-tls-termination-for-ogc-endpoints/) — the transport configuration underneath this.
- [Issuing Scoped API Keys for OGC Clients](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/api-gateway-rate-limiting-and-quota-enforcement/issuing-scoped-api-keys-for-ogc-clients/) — the proportionate mechanism for smaller consumers.
- [Header Preservation and the OGC Trust Boundary](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/) — why inbound identity headers are cleared.

Up one level: [Reverse Proxy Configuration for WMS/WFS](https://www.geospatialportal.org/infrastructure-orchestration-configuration-management/reverse-proxy-configuration-for-wmswfs/).
