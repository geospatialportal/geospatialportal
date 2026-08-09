---
title: "Mapping OIDC Group Claims to GeoNode Roles"
pageTitle: "Mapping OIDC Group Claims to GeoNode Roles"
description: "This procedure makes an OIDC provider's group membership authoritative inside GeoNode, so that adding a user to a directory group grants the matching…"
slug: "mapping-oidc-group-claims-to-geonode-roles"
type: "article"
breadcrumb: "Mapping OIDC Group Claims to GeoNode Roles"
datePublished: "2025-02-18"
dateModified: "2026-07-15"
---
# Mapping OIDC Group Claims to GeoNode Roles

This procedure makes an OIDC provider's group membership authoritative inside GeoNode, so that adding a user to a directory group grants the matching portal role automatically on their next login.

It follows on from [Configuring a Keycloak Realm for GeoNode SSO](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/keycloak-vs-dex-for-oidc-federation/configuring-keycloak-realm-for-geonode-sso/) and belongs to the wider [Core Portal Architecture & Security Boundaries](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/) practice; the realm guide gets a user logged in, and this one decides what that user is allowed to do once the token arrives. The pattern applies whether the issuer is Keycloak or Dex — both can emit a `groups` claim, and GeoNode treats it the same way.

## Prerequisites

Have these in place before editing any mapper or Django setting. A missing claim or an unsynced group is the root of nearly every failure here.

- Working OIDC SSO into **GeoNode 4.x** (the realm and client from the companion guide, or an equivalent Dex setup).
- Admin rights on the provider to add a **group-membership mapper** or a client scope.
- GeoNode **superuser** access to inspect Django groups and layer permissions.
- A naming agreement between directory groups and portal roles, e.g. `gis-editors`, `gis-viewers`, `metadata-stewards` — decide these before wiring them.
- A JWT decoder (`jwt-cli` or `jq` + `base64 -d`) to inspect claims during verification.

The flow below traces a single claim from the directory group where it originates, through the token, into the GeoNode login handler that reconciles it against Django groups and layer ACLs.

<svg viewBox="0 0 900 400" role="img" aria-label="Data flow of a group claim from an identity provider group, into the groups claim of a signed token, through the GeoNode OIDC login handler that maps groups to Django groups and prunes stale membership, ending at enforced layer access control" xmlns="http://www.w3.org/2000/svg" style="max-width:900px;width:100%;height:auto;font-family:inherit">
  <title>From directory group to enforced GeoNode layer permission via the groups claim</title>
  <desc>Left to right. A user belongs to directory groups in the identity provider. A group-membership mapper writes those names into the groups claim of a signed ID token. The token travels to GeoNode, whose OIDC login handler reads the groups claim. The handler maps each claim value to a Django group, creates the user if new, and prunes any Django group membership no longer present in the claim so the provider stays authoritative. The resulting Django group membership drives GeoNode role and permission assignment, which is finally enforced at the per-layer access-control list on every OGC request.</desc>
  <rect x="0" y="0" width="900" height="400" fill="var(--surface,#fff)"/>
  <defs>
    <marker id="gp-grp-a" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="currentColor"/></marker>
    <marker id="gp-grp-b" markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8 z" fill="var(--accent,#0d9488)"/></marker>
  </defs>
  <!-- zone band for GeoNode handler -->
  <rect x="330" y="150" width="252" height="196" rx="14" fill="var(--accent,#0d9488)" fill-opacity="0.05" stroke="var(--accent,#0d9488)" stroke-opacity="0.4" stroke-dasharray="5 4"/>
  <text x="456" y="170" text-anchor="middle" font-size="10.5" letter-spacing="0.5" font-weight="700" fill="var(--accent,#0d9488)">GEONODE LOGIN HANDLER</text>
  <!-- nodes -->
  <g text-anchor="middle" fill="currentColor">
    <rect x="30" y="60" width="170" height="70" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="115" y="88" font-size="12.5" font-weight="700">IdP directory group</text>
    <text x="115" y="107" font-size="10.5" fill="var(--accent,#0d9488)">gis-editors · gis-viewers</text>
    <text x="115" y="121" font-size="10" fill-opacity="0.7">Keycloak or Dex</text>
    <rect x="30" y="230" width="170" height="70" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="115" y="256" font-size="12.5" font-weight="700">Signed token</text>
    <text x="115" y="275" font-size="10.5" fill="var(--accent,#0d9488)">"groups": ["gis-editors"]</text>
    <text x="115" y="290" font-size="10" fill-opacity="0.7">group-membership mapper</text>
    <rect x="352" y="196" width="208" height="54" rx="8" fill="var(--surface,#fff)" stroke="var(--accent,#0d9488)" stroke-width="1.5"/>
    <text x="456" y="218" font-size="12" font-weight="700">map claim → Django group</text>
    <text x="456" y="236" font-size="10.5" fill="var(--accent,#0d9488)">create user if new</text>
    <rect x="352" y="272" width="208" height="54" rx="8" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="456" y="294" font-size="12" font-weight="700">prune stale membership</text>
    <text x="456" y="312" font-size="10.5" fill="var(--accent,#0d9488)">provider stays authoritative</text>
    <rect x="690" y="120" width="180" height="66" rx="9" fill="var(--surface,#fff)" stroke="currentColor" stroke-width="1.4"/>
    <text x="780" y="147" font-size="12.5" font-weight="700">GeoNode role</text>
    <text x="780" y="166" font-size="10.5" fill="var(--accent,#0d9488)">group → permissions</text>
    <rect x="690" y="238" width="180" height="66" rx="9" fill="currentColor" fill-opacity="0.06" stroke="currentColor" stroke-width="1.5"/>
    <text x="780" y="265" font-size="12.5" font-weight="700">Layer ACL</text>
    <text x="780" y="284" font-size="10.5" fill="var(--accent,#0d9488)">enforced per OGC request</text>
  </g>
  <!-- arrows -->
  <g fill="none">
    <path d="M115,130 L115,228" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-grp-a)"/>
    <text x="128" y="182" font-size="10" fill="var(--accent,#0d9488)" text-anchor="start">mapper writes claim</text>
    <path d="M200,265 C270,265 290,223 350,223" stroke="var(--accent,#0d9488)" stroke-width="1.7" marker-end="url(#gp-grp-b)"/>
    <text x="270" y="243" font-size="10" fill="var(--accent,#0d9488)" text-anchor="middle">token in</text>
    <path d="M456,250 L456,270" stroke="currentColor" stroke-width="1.5" marker-end="url(#gp-grp-a)"/>
    <path d="M560,214 C620,214 636,160 688,155" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-grp-a)"/>
    <path d="M780,186 L780,236" stroke="currentColor" stroke-width="1.6" marker-end="url(#gp-grp-a)"/>
    <text x="793" y="215" font-size="10" fill="var(--accent,#0d9488)" text-anchor="start">enforce</text>
  </g>
</svg>

## Step-by-step implementation

### 1. Emit a groups claim from the provider

The provider must place group names into a `groups` claim inside the token GeoNode receives. In Keycloak this is a group-membership mapper attached to the client (or a shared client scope); the key detail is emitting bare names so the downstream match is a simple string comparison.

```json
{
  "name": "geonode-groups",
  "protocol": "openid-connect",
  "protocolMapper": "oidc-group-membership-mapper",
  "config": {
    "claim.name": "groups",
    "full.path": "false",
    "id.token.claim": "true",
    "access.token.claim": "true",
    "userinfo.token.claim": "true"
  }
}
```

For Dex the equivalent lives in the connector: an LDAP connector's `groupSearch` populates `groups` from a directory attribute, and the OIDC scope must request `groups` for the claim to appear. Either way, confirm the claim is present before touching GeoNode — a mapper that writes only to the access token but not the ID token is a frequent cause of an empty result.

### 2. Read the claim in GeoNode and map to Django groups

Override the OIDC backend so that each login reconciles the token's `groups` against Django group membership. This method runs on every authentication, which is what makes the mapping continuous rather than one-time.

```python
# geonode custom OIDC backend — map the groups claim onto Django groups
from django.contrib.auth.models import Group
from mozilla_django_oidc.auth import OIDCAuthenticationBackend

# directory group name -> GeoNode/Django group name
GROUP_ROLE_MAP = {
    "gis-editors": "editors",
    "gis-viewers": "viewers",
    "metadata-stewards": "metadata_stewards",
}


class GroupMappingOIDCBackend(OIDCAuthenticationBackend):
    def _sync_groups(self, user, claims):
        claimed = claims.get("groups", []) or []
        target_names = {
            GROUP_ROLE_MAP[g] for g in claimed if g in GROUP_ROLE_MAP
        }
        # add memberships the claim asserts
        for name in target_names:
            group, _ = Group.objects.get_or_create(name=name)
            user.groups.add(group)
        return target_names

    def create_user(self, claims):
        user = super().create_user(claims)
        self._sync_groups(user, claims)
        return user

    def update_user(self, user, claims):
        user = super().update_user(user, claims)
        self._sync_groups(user, claims)
        return user
```

Point Django at the custom backend so it replaces the stock one.

```python
# local_settings.py
AUTHENTICATION_BACKENDS = (
    "geonode_portal.auth.GroupMappingOIDCBackend",
    "django.contrib.auth.backends.ModelBackend",
)
```

### 3. Make membership authoritative by pruning

Adding groups is only half the contract. If a user is removed from a directory group, that removal must revoke the portal role too, otherwise access lingers after off-boarding. Extend the sync to prune any managed group not present in the current claim, while leaving groups the portal manages itself untouched.

```python
# extend GroupMappingOIDCBackend: prune managed groups absent from the claim
MANAGED_GROUPS = set(GROUP_ROLE_MAP.values())


def _sync_groups(self, user, claims):
    claimed = claims.get("groups", []) or []
    target_names = {
        GROUP_ROLE_MAP[g] for g in claimed if g in GROUP_ROLE_MAP
    }
    current = set(user.groups.values_list("name", flat=True))

    # add asserted memberships
    for name in target_names - current:
        group, _ = Group.objects.get_or_create(name=name)
        user.groups.add(group)

    # revoke managed memberships the claim no longer asserts
    for name in (current & MANAGED_GROUPS) - target_names:
        user.groups.remove(Group.objects.get(name=name))
    return target_names
```

Scoping the prune to `MANAGED_GROUPS` is deliberate: it keeps the provider authoritative over exactly the groups it owns without clobbering local-only groups an admin assigned by hand.

### 4. Enforce at the layer ACL

Django group membership is the input; the enforcement happens when GeoNode translates a group into concrete permissions on datasets. Grant the portal role its object-level permissions once, and every synced member inherits them.

```python
# grant a Django group standard view/download permissions on a dataset
from geonode.layers.models import Dataset
from guardian.shortcuts import assign_perm
from django.contrib.auth.models import Group

viewers = Group.objects.get(name="viewers")
for ds in Dataset.objects.filter(group__isnull=False):
    assign_perm("view_resourcebase", viewers, ds.resourcebase_ptr)
    assign_perm("download_resourcebase", viewers, ds.resourcebase_ptr)
```

Because permissions attach to the group rather than the individual, the whole chain stays maintainable: the directory decides membership, the login handler reconciles it, and the ACL enforces it on every WMS, WFS, and CSW request. Fitting these roles into a tenant-scoped model is the subject of [How to Configure GeoNode User Roles for Agency Teams](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/how-to-configure-geonode-user-roles-for-agency-teams/).

## Deciding what the directory is allowed to control

A group mapping is a delegation: it hands part of the portal's authorisation model to whoever administers the directory. That is usually correct — the directory is where joiners and leavers are already processed — but it is only safe when the boundary is explicit. Without one, a directory administrator who creates a group for an unrelated purpose can grant portal permissions by accident, and a portal administrator can grant permissions that the next login silently removes.

<svg viewBox="0 0 790 240" role="img" aria-label="Three categories of portal group. Directory-managed groups are created and revoked only by the claim mapping. Portal-managed groups are never touched by the mapping. Reserved groups such as superusers can never be granted by a claim at all. Each category is shown with who may add a member, who may remove one, and what happens on the next login." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:790px;display:block;margin:1.5rem auto;">
  <title>Which groups the claim mapping owns, and which it must never touch</title>
  <desc>Three bands: directory-managed, portal-managed, and reserved, each stating who may add and remove members and what the next login does to that membership.</desc>
  <rect x="0" y="0" width="790" height="240" fill="var(--surface,#fff)"/>
  <rect x="14" y="20" width="762" height="66" rx="8" fill="var(--accent,#0d9488)" opacity="0.1"/>
  <rect x="14" y="20" width="762" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="1.7" opacity="0.6"/>
  <text x="30" y="44" font-size="12.5" font-weight="700" fill="currentColor">Directory-managed</text>
  <text x="30" y="64" font-size="11" fill="currentColor" opacity="0.85">gis-editors, gis-viewers, agency-* — named by an agreed prefix</text>
  <text x="30" y="80" font-size="11" fill="currentColor" opacity="0.85">added and removed only by the claim; the next login is authoritative</text>
  <text x="600" y="56" font-size="11" font-weight="600" fill="currentColor">pruned on login</text>
  <rect x="14" y="96" width="762" height="66" rx="8" fill="none" stroke="currentColor" stroke-width="1.5" opacity="0.5"/>
  <text x="30" y="120" font-size="12.5" font-weight="700" fill="currentColor">Portal-managed</text>
  <text x="30" y="140" font-size="11" fill="currentColor" opacity="0.85">project teams, temporary review groups, per-dataset stewardship</text>
  <text x="30" y="156" font-size="11" fill="currentColor" opacity="0.85">granted in the portal; the mapping must not see or remove them</text>
  <text x="600" y="132" font-size="11" font-weight="600" fill="currentColor">untouched on login</text>
  <rect x="14" y="172" width="762" height="56" rx="8" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="6 4" opacity="0.6"/>
  <text x="30" y="196" font-size="12.5" font-weight="700" fill="currentColor">Reserved</text>
  <text x="30" y="216" font-size="11" fill="currentColor" opacity="0.85">superuser, staff, anything that can change the mapping itself</text>
  <text x="600" y="204" font-size="11" font-weight="600" fill="currentColor">never claimable</text>
</svg>

The third band matters most and is the cheapest to enforce: keep an explicit deny list so that no directory group, however named, can ever map to portal administration. Otherwise the mapping becomes a privilege-escalation path that runs through a system with different administrators and a different change process — creating a group called `superuser` in the directory should be a harmless mistake, not a way to take over the portal.

## Verification

Decode a real token, confirm the claim, then check the resulting role assignment inside GeoNode.

```bash
# 1. Obtain a token for a test user and decode its payload to confirm the groups claim
TOKEN=$(curl -fsS -X POST https://id.agency.gov/realms/geoportal/protocol/openid-connect/token \
  -d grant_type=password -d client_id=geonode-portal \
  -d client_secret="$OIDC_RP_CLIENT_SECRET" \
  -d username=testeditor -d password="$TEST_PW" -d scope="openid groups" | jq -r .access_token)

echo "$TOKEN" | cut -d. -f2 | base64 -d 2>/dev/null | jq '.groups'
#   [ "gis-editors" ]
```

```bash
# 2. After the user logs in once, confirm GeoNode created the mapped Django group membership
geonode manage shell -c "
from django.contrib.auth import get_user_model
u = get_user_model().objects.get(username='testeditor')
print(sorted(g.name for g in u.groups.all()))
"
#   ['editors']

# 3. Confirm the mapped group carries the expected object permission on a dataset
geonode manage shell -c "
from guardian.shortcuts import get_perms
from django.contrib.auth.models import Group
from geonode.layers.models import Dataset
g = Group.objects.get(name='editors')
print(get_perms(g, Dataset.objects.first().resourcebase_ptr))
"
#   ['view_resourcebase', 'change_resourcebase', 'download_resourcebase']
```

A `groups` array in step 1, the mapped `['editors']` membership in step 2, and the expected permission list in step 3 confirm the claim propagated all the way to the ACL. Remove a test user from the directory group and log in again to confirm the prune revokes the role.

## Rollout without locking anyone out

Turning the mapping on is the risky moment, because the first login after deployment applies the pruning logic to real accounts. If the claim is missing, misspelled, or scoped so it is only present for some users, the mapping will faithfully conclude those users belong to no groups and remove the memberships they had. The portal will not error — it will quietly downgrade people, and the reports will arrive one at a time over the following days as each person next logs in.

Roll out in three passes with a switch between them. First run in observation mode: compute the mapping on every login, log the difference between current and intended membership, and change nothing. Leave it there long enough to cover the least-frequent logins — a weekly reporting user is exactly the account whose claim turns out to be missing. Second, enable additive mode: grant what the claim implies but never remove. Third, enable pruning, once the observation log has been empty of surprises for a full cycle.

<svg viewBox="0 0 800 216" role="img" aria-label="A three-stage rollout of claim-based group mapping. Observation mode logs the difference between actual and intended membership without changing anything. Additive mode grants memberships implied by the claim but removes none. Enforcing mode both grants and prunes. Each stage lists the exit condition that must be met before advancing." xmlns="http://www.w3.org/2000/svg" style="width:100%;max-width:800px;display:block;margin:1.5rem auto;">
  <title>Three-stage rollout, with an exit condition for each stage</title>
  <desc>Three stages left to right — observe, add only, enforce — each with what it does to memberships and the measurable condition for moving to the next.</desc>
  <defs><marker id="rol-a" markerWidth="9" markerHeight="6.5" refX="8.4" refY="3.25" orient="auto"><polygon points="0 0, 9 3.25, 0 6.5" fill="currentColor" opacity="0.7"/></marker></defs>
  <rect x="0" y="0" width="800" height="216" fill="var(--surface,#fff)"/>
  <rect x="14" y="26" width="240" height="110" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="134" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">1 · Observe</text>
  <text x="134" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">compute and log the diff</text>
  <text x="134" y="94" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">change nothing</text>
  <text x="134" y="120" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">exit: every active user has logged in once</text>
  <rect x="278" y="26" width="240" height="110" rx="8" fill="var(--accent,#0d9488)" opacity="0.08"/>
  <rect x="278" y="26" width="240" height="110" rx="8" fill="none" stroke="currentColor" stroke-width="1.6" opacity="0.5"/>
  <text x="398" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">2 · Add only</text>
  <text x="398" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">grant what the claim implies</text>
  <text x="398" y="94" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">never remove</text>
  <text x="398" y="120" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">exit: diff log empty for a full cycle</text>
  <rect x="542" y="26" width="244" height="110" rx="8" fill="var(--accent,#0d9488)" opacity="0.16"/>
  <rect x="542" y="26" width="244" height="110" rx="8" fill="none" stroke="currentColor" stroke-width="1.8" opacity="0.6"/>
  <text x="664" y="52" text-anchor="middle" font-size="12.5" font-weight="700" fill="currentColor">3 · Enforce</text>
  <text x="664" y="76" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">grant and prune managed groups</text>
  <text x="664" y="94" text-anchor="middle" font-size="11" fill="currentColor" opacity="0.85">portal-managed groups untouched</text>
  <text x="664" y="120" text-anchor="middle" font-size="10.5" font-weight="600" fill="currentColor">keep the diff log — it is now the audit trail</text>
  <line x1="256" y1="80" x2="274" y2="80" stroke="currentColor" stroke-width="1.7" marker-end="url(#rol-a)" opacity="0.6"/>
  <line x1="520" y1="80" x2="538" y2="80" stroke="currentColor" stroke-width="1.7" marker-end="url(#rol-a)" opacity="0.6"/>
  <text x="16" y="170" font-size="11.5" font-weight="700" fill="currentColor">The one-way door</text>
  <text x="16" y="190" font-size="11" fill="currentColor" opacity="0.85">Stage 3 removes memberships that nobody recorded elsewhere. Export current membership before enabling it, so a bad</text>
  <text x="16" y="208" font-size="11" fill="currentColor" opacity="0.85">claim mapping can be undone from data rather than from memory.</text>
</svg>

Keep a break-glass account outside the mapping entirely — a local portal administrator with a strong credential, excluded from pruning and monitored — because the failure mode this rollout protects against is precisely the one that would otherwise leave nobody able to fix it.

## Troubleshooting matrix

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| `groups` claim absent from the decoded token | Mapper not writing to the ID/access token, or scope not requested | Enable the claim on both tokens; add `groups` to `OIDC_RP_SCOPES` |
| Claim present but no Django group created | Directory name missing from `GROUP_ROLE_MAP` | Add the mapping entry; names are matched case-sensitively |
| User keeps a role after removal from the group | Prune step not implemented or group outside `MANAGED_GROUPS` | Add the revoke loop; include the group name in `MANAGED_GROUPS` |
| Hierarchical names like `/agency/gis-editors` don't match | Provider emitting full group paths | Set `full.path` to `false` in the mapper, or strip the prefix before matching |
| Admin-assigned local groups get removed on login | Prune scope too broad | Restrict the prune to `MANAGED_GROUPS`; never prune all groups |
| Correct group but user can't see layers | Permissions never assigned to the group | Run the `assign_perm` grant for the group on the target datasets |
| Stock backend still runs instead of the custom one | `AUTHENTICATION_BACKENDS` not updated | Put the custom backend first and restart GeoNode |

## Related

- [Configuring a Keycloak Realm for GeoNode SSO](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/keycloak-vs-dex-for-oidc-federation/configuring-keycloak-realm-for-geonode-sso/) — the realm and client that emit the `groups` claim this guide consumes.
- [How to Configure GeoNode User Roles for Agency Teams](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/implementing-rbac-for-multi-tenant-gis-portals/how-to-configure-geonode-user-roles-for-agency-teams/) — shaping the roles these mapped groups grant.

Up one level: [Keycloak vs Dex for OIDC Federation in Geospatial Portals](https://www.geospatialportal.org/core-portal-architecture-security-boundaries/keycloak-vs-dex-for-oidc-federation/).
