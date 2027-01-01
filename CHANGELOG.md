## [2.2.0](https://github.com/Keimelion/Keimelion-API/compare/v2.1.0...v2.2.0) (2027-01-01)

### Features

* /v1/auth/oauth/:provider/sign-up confirm before creating an account (KEI-319) ([#256](https://github.com/Keimelion/Keimelion-API/issues/256)) ([ceb3b43](https://github.com/Keimelion/Keimelion-API/commit/ceb3b438884c2806b9dcfcb097000ee154544a9f))
* /v1/users/me set a password, link and unlink a provider, link Google by email (KEI-319) ([#253](https://github.com/Keimelion/Keimelion-API/issues/253)) ([0a77ab8](https://github.com/Keimelion/Keimelion-API/commit/0a77ab8a9637c95e10e7ba454edc399ea13b51b0))

### Bug Fixes

* emails link the privacy policy of the web app, drop LANDING_URL (KEI-321) ([#255](https://github.com/Keimelion/Keimelion-API/issues/255)) ([b2aa3fc](https://github.com/Keimelion/Keimelion-API/commit/b2aa3fc1056f4ae57aaf24dc204ac78ad0e04d65))

## [2.1.0](https://github.com/Keimelion/Keimelion-API/compare/v2.0.0...v2.1.0) (2027-01-01)

### Features

* POST /v1/auth/oauth/:provider sign in with Google (KEI-6) ([#252](https://github.com/Keimelion/Keimelion-API/issues/252)) ([4e89f8f](https://github.com/Keimelion/Keimelion-API/commit/4e89f8f59ed1530f16989e817d7075bbeaadf882))

## [2.0.0](https://github.com/Keimelion/Keimelion-API/compare/v1.0.0...v2.0.0) (2026-12-26)

### ⚠ BREAKING CHANGES

* db/entities/users move link tokens out, drop first and last name (KEI-299) ([#237](https://github.com/Keimelion/Keimelion-API/issues/237))

### Features

* /v1/admin/lists admins publish creator lists to inspiration (KEI-286) ([#228](https://github.com/Keimelion/Keimelion-API/issues/228)) ([b3edfd2](https://github.com/Keimelion/Keimelion-API/commit/b3edfd2adaa22b198e4028da62a17a37871731f6))
* /v1/admin/lists filter on isInspiration and language (KEI-289) ([#230](https://github.com/Keimelion/Keimelion-API/issues/230)) ([7a0959f](https://github.com/Keimelion/Keimelion-API/commit/7a0959fbf044fc513b96dc78695cd2f40bb94d22))
* /v1/admin/lists language of inspiration lists, copied from the creator (KEI-290) ([#229](https://github.com/Keimelion/Keimelion-API/issues/229)) ([8fcd997](https://github.com/Keimelion/Keimelion-API/commit/8fcd9973b974b742600466f5c6b708b5997844a0))
* /v1/items filter by budget and shop (KEI-259) ([#235](https://github.com/Keimelion/Keimelion-API/issues/235)) ([44ef3ff](https://github.com/Keimelion/Keimelion-API/commit/44ef3ff3e4d52a5f829f69602ac21f6d116baf87))
* /v1/lists dedicated cover image on inspiration lists (KEI-295) ([#233](https://github.com/Keimelion/Keimelion-API/issues/233)) ([8018e6a](https://github.com/Keimelion/Keimelion-API/commit/8018e6a69ce19d932b15941bcc661af351886098))
* /v1/users/me change the account email, revoke sessions on new password (KEI-30) ([#236](https://github.com/Keimelion/Keimelion-API/issues/236)) ([ccc53d1](https://github.com/Keimelion/Keimelion-API/commit/ccc53d1496973d6541915936f290aa588a3b22a1))
* admin creates users of any role and verifies a user email ([#223](https://github.com/Keimelion/Keimelion-API/issues/223)) ([ebb1167](https://github.com/Keimelion/Keimelion-API/commit/ebb116792bbd6c4bb6b126961df46ab98a37e406)), references [Keimelion/Keimelion-SDK#86](https://github.com/Keimelion/Keimelion-SDK/issues/86)
* admins and moderators ban and unban users (KEI-24) ([#226](https://github.com/Keimelion/Keimelion-API/issues/226)) ([38d2a26](https://github.com/Keimelion/Keimelion-API/commit/38d2a26107319db9b17c8ffd763d39afff9b23a7))
* packages/sdk export catalog field limits, cap the list description (KEI-162) ([#238](https://github.com/Keimelion/Keimelion-API/issues/238)) ([5f2ca5f](https://github.com/Keimelion/Keimelion-API/commit/5f2ca5f52deea730efdc96cf48c5ee2f6e0e4e97))

### Bug Fixes

* uploads apply the EXIF orientation of photos (KEI-294) ([#232](https://github.com/Keimelion/Keimelion-API/issues/232)) ([2f85a06](https://github.com/Keimelion/Keimelion-API/commit/2f85a06207673cb3bc6d96d9f6c43a1d97b4ba4e))

### Code Refactoring

* db/entities/users move link tokens out, drop first and last name (KEI-299) ([#237](https://github.com/Keimelion/Keimelion-API/issues/237)) ([d1e1f6f](https://github.com/Keimelion/Keimelion-API/commit/d1e1f6f25cb7cff4501627c91df3a60cca792569))

## [1.0.0](https://github.com/Keimelion/Keimelion-API/compare/v0.2.0...v1.0.0) (2026-12-19)

### ⚠ BREAKING CHANGES

* release 1.0.0, breaking changes bump the major version (KEI-279) (#208)
* **deps-dev:** in the header (<a
href="https://redirect.github.com/conventional-changelog/commitlint/issues/5104">#5104</a>)
(<a
href="https://github.com/conventional-changelog/commitlint/commit/2229164b28a1e34b4ba6b7c6a735a6bbae206895">2229164</a>)</li>
</ul>
</blockquote>
</details>
<details>
<summary>Commits</summary>
<ul>
<li><a
href="https://github.com/conventional-changelog/commitlint/commit/c0bce295b8c1fbc4f692ec05fb760c8b157fb708"><code>c0bce29</code></a>
v21.3.0</li>
<li><a
href="https://github.com/conventional-changelog/commitlint/commit/1b8d3293cad79ed27c88eca59cbd07cf59b944d4"><code>1b8d329</code></a>
feat(ensure): ignore email trailer lines in max-line-length (<a
href="https://github.com/conventional-changelog/commitlint/tree/HEAD/@commitlint/config-conventional/issues/5160">#5160</a>)</li>
<li><a
href="https://github.com/conventional-changelog/commitlint/commit/411e8998ca34bcdbae464cacc5563e873de85ae6"><code>411e899</code></a>
fix(parse): parse commit types in any script (<a
href="https://github.com/conventional-changelog/commitlint/tree/HEAD/@commitlint/config-conventional/issues/5137">#5137</a>)</li>
<li><a
href="https://github.com/conventional-changelog/commitlint/commit/2229164b28a1e34b4ba6b7c6a735a6bbae206895"><code>2229164</code></a>
feat(rules): add header-breaking-change to reject BREAKING CHANGE in the
head...</li>
<li>See full diff in <a
href="https://github.com/conventional-changelog/commitlint/commits/v21.3.0/@commitlint/config-conventional">compare
view</a></li>
</ul>
</details>
<br />


[![Dependabot compatibility
score](https://dependabot-badges.githubapp.com/badges/compatibility_score?dependency-name=@commitlint/config-conventional&package-manager=npm_and_yarn&previous-version=21.2.4&new-version=21.3.0)](https://docs.github.com/en/github/managing-security-vulnerabilities/about-dependabot-security-updates#about-compatibility-scores)

Dependabot will resolve any conflicts with this PR as long as you don't
alter it yourself. You can also trigger a rebase manually by commenting
`@dependabot rebase`.

[//]: # (dependabot-automerge-start)
[//]: # (dependabot-automerge-end)

### Features

* /v1/admin/items per-shop URL strategies, stored affiliate URL and generation job (KEI-168) ([#113](https://github.com/Keimelion/Keimelion-API/issues/113)) ([d788f26](https://github.com/Keimelion/Keimelion-API/commit/d788f261bd180c6cb463a015585f175e697d9c06))
* /v1/admin/items record item contributions and embed them in the item detail (KEI-185) ([#133](https://github.com/Keimelion/Keimelion-API/issues/133)) ([7fcc42f](https://github.com/Keimelion/Keimelion-API/commit/7fcc42f4781a90e2e792d51c0b42609eecaf79de)), closes [Keimelion/Keimelion-SDK#24](https://github.com/Keimelion/Keimelion-SDK/issues/24)
* /v1/admin/items resolve source shop from source URL (KEI-167) ([#112](https://github.com/Keimelion/Keimelion-API/issues/112)) ([b25c585](https://github.com/Keimelion/Keimelion-API/commit/b25c5857facc6883cf04e0b4958a09e2598b4b79))
* /v1/admin/users resend the staff invitation, stored user status (KEI-183) ([#127](https://github.com/Keimelion/Keimelion-API/issues/127)) ([a1a1db9](https://github.com/Keimelion/Keimelion-API/commit/a1a1db99699e3733d37df812e47ea17459926e21)), closes [#18](https://github.com/Keimelion/Keimelion-API/issues/18) [#18](https://github.com/Keimelion/Keimelion-API/issues/18)
* /v1/auth add a 7-day email verification grace period (KEI-224) ([#143](https://github.com/Keimelion/Keimelion-API/issues/143)) ([5921bf8](https://github.com/Keimelion/Keimelion-API/commit/5921bf80da4473426d2ed34fb2ed0ce13d1b2372))
* /v1/auth add resend-verification, hash verify token, gate refresh on verification (KEI-188) ([#130](https://github.com/Keimelion/Keimelion-API/issues/130)) ([3ab933f](https://github.com/Keimelion/Keimelion-API/commit/3ab933f3f607f3d45c2700138ee9a572502d2cbb)), closes [Keimelion/Keimelion-SDK#21](https://github.com/Keimelion/Keimelion-SDK/issues/21) [SDK#21](https://github.com/Keimelion/SDK/issues/21) [SDK#21](https://github.com/Keimelion/SDK/issues/21) [Keimelion-SDK#21](https://github.com/Keimelion/Keimelion-SDK/issues/21)
* /v1/auth make verify-email idempotent until the link expires (KEI-223) ([#144](https://github.com/Keimelion/Keimelion-API/issues/144)) ([03fcd56](https://github.com/Keimelion/Keimelion-API/commit/03fcd56b0e3224c1def419ba6288170cc0610de5)), closes [Keimelion/Keimelion-SDK#36](https://github.com/Keimelion/Keimelion-SDK/issues/36) [Keimelion-SDK#36](https://github.com/Keimelion/Keimelion-SDK/issues/36)
* /v1/collaborators/invites preview, my invitations, accept and decline by id, resend (KEI-212) ([#163](https://github.com/Keimelion/Keimelion-API/issues/163)) ([eb6622c](https://github.com/Keimelion/Keimelion-API/commit/eb6622c0271f17bb6f885405f5116e39f6dc414a)), closes [Keimelion/Keimelion-SDK#50](https://github.com/Keimelion/Keimelion-SDK/issues/50)
* /v1/items browse tag filter, lists holding an item and short share codes (KEI-242) ([#168](https://github.com/Keimelion/Keimelion-API/issues/168)) ([7ac40e2](https://github.com/Keimelion/Keimelion-API/commit/7ac40e2c5b3d9918d3c219e8b0038b9c0c7014c4)), closes [Keimelion/Keimelion-SDK#54](https://github.com/Keimelion/Keimelion-SDK/issues/54)
* /v1/items trending sort from recent reservations and list adds (KEI-252) ([#190](https://github.com/Keimelion/Keimelion-API/issues/190)) ([7387768](https://github.com/Keimelion/Keimelion-API/commit/73877688c2ddcf7915208b885d1c1e1780a0c0e7)), closes [Keimelion/Keimelion-SDK#60](https://github.com/Keimelion/Keimelion-SDK/issues/60) [Keimelion/Keimelion-SDK#60](https://github.com/Keimelion/Keimelion-SDK/issues/60)
* /v1/items/from-url domain-based product scrapers with generic fallback (KEI-235) ([#166](https://github.com/Keimelion/Keimelion-API/issues/166)) ([c860b91](https://github.com/Keimelion/Keimelion-API/commit/c860b915ea748d563fc887c75c70dfe1d33243a5))
* /v1/list-items per-list customName, /v1/items update removed (KEI-170) ([#115](https://github.com/Keimelion/Keimelion-API/issues/115)) ([98ba88a](https://github.com/Keimelion/Keimelion-API/commit/98ba88a0c57cd91cd53587467dd9359eb99a49d8)), closes [Keimelion-SDK#16](https://github.com/Keimelion/Keimelion-SDK/issues/16)
* /v1/lists add an optional date-only eventDate, nulls-last sort with id tiebreaker (KEI-189) ([#129](https://github.com/Keimelion/Keimelion-API/issues/129)) ([7012283](https://github.com/Keimelion/Keimelion-API/commit/701228383e71151dc13357481ca273b8a5d4dff5)), closes [Keimelion/Keimelion-SDK#20](https://github.com/Keimelion/Keimelion-SDK/issues/20) [Keimelion-SDK#20](https://github.com/Keimelion/Keimelion-SDK/issues/20)
* /v1/lists collaborators add decline, revoke, remove and leave (KEI-186) ([#131](https://github.com/Keimelion/Keimelion-API/issues/131)) ([30a9df7](https://github.com/Keimelion/Keimelion-API/commit/30a9df7554cfd135d41bd31ee7654fe9ba10cc1a)), closes [Keimelion/Keimelion-SDK#22](https://github.com/Keimelion/Keimelion-SDK/issues/22)
* /v1/lists keep an unattachable source URL as the list item customUrl (KEI-184) ([#132](https://github.com/Keimelion/Keimelion-API/issues/132)) ([d093659](https://github.com/Keimelion/Keimelion-API/commit/d093659ce69855c838cb32c9f9add6eafe3c1e27)), closes [Keimelion/Keimelion-SDK#23](https://github.com/Keimelion/Keimelion-SDK/issues/23) [#23](https://github.com/Keimelion/Keimelion-API/issues/23)
* /v1/lists list editor items, visibility and batch reorder (KEI-229) ([#156](https://github.com/Keimelion/Keimelion-API/issues/156)) ([b55169e](https://github.com/Keimelion/Keimelion-API/commit/b55169e6987f4ffdba4ecd7689a9c3a583cc6d72)), closes [Keimelion/Keimelion-SDK#39](https://github.com/Keimelion/Keimelion-SDK/issues/39)
* /v1/lists/:id/collaborators keep expired invites and resend them (KEI-240) ([#169](https://github.com/Keimelion/Keimelion-API/issues/169)) ([015f00c](https://github.com/Keimelion/Keimelion-API/commit/015f00c5ca76b52c11723064c3dfa286e60215eb)), closes [Keimelion/Keimelion-SDK#55](https://github.com/Keimelion/Keimelion-SDK/issues/55)
* /v1/lists/:id/duplicate copy an own or inspiration list (KEI-239) ([#167](https://github.com/Keimelion/Keimelion-API/issues/167)) ([f29100a](https://github.com/Keimelion/Keimelion-API/commit/f29100ad35c242a4d2b72fdb64c955732288c104)), closes [Keimelion/Keimelion-SDK#53](https://github.com/Keimelion/Keimelion-SDK/issues/53)
* /v1/lists/:id/items add a product with URL and GTIN dedup, create endpoints removed (KEI-169) ([#116](https://github.com/Keimelion/Keimelion-API/issues/116)) ([66e8f92](https://github.com/Keimelion/Keimelion-API/commit/66e8f9266b3f6683718ab0290d5f22103aee1e3e)), closes [Keimelion-SDK#17](https://github.com/Keimelion/Keimelion-SDK/issues/17)
* /v1/lists/:id/items/from-url answer an item draft instead of creating it (KEI-206) ([#158](https://github.com/Keimelion/Keimelion-API/issues/158)) ([d2ae5aa](https://github.com/Keimelion/Keimelion-API/commit/d2ae5aa95e257cc4abe7cc6076e528593ba56a34)), closes [Keimelion/Keimelion-SDK#41](https://github.com/Keimelion/Keimelion-SDK/issues/41)
* /v1/lists/:id/items/from-url scrape OG tags into a new item (KEI-67) ([#157](https://github.com/Keimelion/Keimelion-API/issues/157)) ([458c94c](https://github.com/Keimelion/Keimelion-API/commit/458c94c384d0522f695aa98cb60c33b16544035b)), closes [Keimelion/Keimelion-SDK#40](https://github.com/Keimelion/Keimelion-SDK/issues/40)
* /v1/lists/:id/visibility owner-only switch and private lists hidden from guests (KEI-233) ([#162](https://github.com/Keimelion/Keimelion-API/issues/162)) ([2bb9dd0](https://github.com/Keimelion/Keimelion-API/commit/2bb9dd0c2c41005ebb40a2e69db82d261b0a44b9)), closes [Keimelion/Keimelion-SDK#49](https://github.com/Keimelion/Keimelion-SDK/issues/49)
* /v1/public shadow ban hides everything a banned account owns (KEI-241) ([#171](https://github.com/Keimelion/Keimelion-API/issues/171)) ([23f99ba](https://github.com/Keimelion/Keimelion-API/commit/23f99ba51a623b6e7c9290cb754f87c102f2ed28))
* /v1/public/inspiration-lists official example lists and read-only guard (KEI-215) ([#164](https://github.com/Keimelion/Keimelion-API/issues/164)) ([f1d65f6](https://github.com/Keimelion/Keimelion-API/commit/f1d65f67cffce5645074a14b0eb6932468598760))
* /v1/public/item-sources/:id/click record the click and redirect (KEI-15) ([#153](https://github.com/Keimelion/Keimelion-API/issues/153)) ([327570c](https://github.com/Keimelion/Keimelion-API/commit/327570c250c3b8289aae94d9683c07ed5f641f15)), closes [Keimelion/Keimelion-SDK#38](https://github.com/Keimelion/Keimelion-SDK/issues/38)
* /v1/reservations guest emails, owner digest and user email preferences (KEI-200) ([#152](https://github.com/Keimelion/Keimelion-API/issues/152)) ([8cc257b](https://github.com/Keimelion/Keimelion-API/commit/8cc257b199e859c257ec38a7dae7f556dbc9a4d2))
* /v1/users/me first name and last name on the user profile (KEI-232) ([#160](https://github.com/Keimelion/Keimelion-API/issues/160)) ([a8166d9](https://github.com/Keimelion/Keimelion-API/commit/a8166d910b8388f5229bd11082f880ea21371bc3)), closes [Keimelion/Keimelion-SDK#47](https://github.com/Keimelion/Keimelion-SDK/issues/47) [Keimelion-SDK#47](https://github.com/Keimelion/Keimelion-SDK/issues/47)
* /v1/users/me/reservations expose list eventDate (KEI-258) ([#191](https://github.com/Keimelion/Keimelion-API/issues/191)) ([501fde0](https://github.com/Keimelion/Keimelion-API/commit/501fde0163fb7443da2ec760c04dabc89e12e4df)), closes [Keimelion/Keimelion-SDK#64](https://github.com/Keimelion/Keimelion-SDK/issues/64) [Keimelion/Keimelion-SDK#64](https://github.com/Keimelion/Keimelion-SDK/issues/64)
* /v1/users/me/reservations gift sources, categories and list occasion (KEI-213) ([#161](https://github.com/Keimelion/Keimelion-API/issues/161)) ([4aea3a8](https://github.com/Keimelion/Keimelion-API/commit/4aea3a85d32a64ec324bf83fc289060df5be232e)), closes [Keimelion/Keimelion-SDK#48](https://github.com/Keimelion/Keimelion-SDK/issues/48) [Keimelion-SDK#48](https://github.com/Keimelion/Keimelion-SDK/issues/48)
* /v1/users/me/viewed-lists keep the public lists a user opened (KEI-267) ([#192](https://github.com/Keimelion/Keimelion-API/issues/192)) ([ee65123](https://github.com/Keimelion/Keimelion-API/commit/ee65123e1c47e4e1fa7de2eb101c93af856f9f75)), closes [Keimelion/Keimelion-SDK#65](https://github.com/Keimelion/Keimelion-SDK/issues/65)
* auth extension codes open an extension session from the web app (KEI-128) ([#207](https://github.com/Keimelion/Keimelion-API/issues/207)) ([7599c3c](https://github.com/Keimelion/Keimelion-API/commit/7599c3c729c27b1651f94e75c21f6ec24f829c58)), closes [Keimelion/Keimelion-SDK#81](https://github.com/Keimelion/Keimelion-SDK/issues/81)
* auth.service, collaborators.service send account and invitation emails (KEI-176) ([#114](https://github.com/Keimelion/Keimelion-API/issues/114)) ([8e1fc47](https://github.com/Keimelion/Keimelion-API/commit/8e1fc473d8a313d540701674c0708a706d0e1100)), closes [#15](https://github.com/Keimelion/Keimelion-API/issues/15) [#15](https://github.com/Keimelion/Keimelion-API/issues/15)
* cron/jobs clear expired email verify tokens, refuse banned accounts (KEI-223) ([#151](https://github.com/Keimelion/Keimelion-API/issues/151)) ([496c477](https://github.com/Keimelion/Keimelion-API/commit/496c47743c457482316788ac5c897a254b36d4a1)), closes [#144](https://github.com/Keimelion/Keimelion-API/issues/144)
* cron/jobs purge guest reservation personal data after retention (KEI-20) ([#155](https://github.com/Keimelion/Keimelion-API/issues/155)) ([8409a5e](https://github.com/Keimelion/Keimelion-API/commit/8409a5ee49cad7f6b7120492b00776abf164cb58))
* db/entities drop purchased item status and archived list status (KEI-187) ([#128](https://github.com/Keimelion/Keimelion-API/issues/128)) ([a296d59](https://github.com/Keimelion/Keimelion-API/commit/a296d59a27dae73fb5363daf6d492bea6addd1fa)), closes [Keimelion-SDK#19](https://github.com/Keimelion/Keimelion-SDK/issues/19)
* GET /v1/admin/stats daily activity stats (KEI-244) ([#181](https://github.com/Keimelion/Keimelion-API/issues/181)) ([e465c94](https://github.com/Keimelion/Keimelion-API/commit/e465c945ffc04918eacfa1adc38df0b5a5367f24)), closes [Keimelion/Keimelion-SDK#56](https://github.com/Keimelion/Keimelion-SDK/issues/56)
* GET /v1/items search and category filters (KEI-231) ([#159](https://github.com/Keimelion/Keimelion-API/issues/159)) ([36a4838](https://github.com/Keimelion/Keimelion-API/commit/36a4838a5d1517ae2d168169ffa8a0d01b663a7d)), closes [Keimelion/Keimelion-SDK#46](https://github.com/Keimelion/Keimelion-SDK/issues/46)
* item count on each list of GET /lists (KEI-127) ([#206](https://github.com/Keimelion/Keimelion-API/issues/206)) ([f272fe4](https://github.com/Keimelion/Keimelion-API/commit/f272fe4b739693df5a958a1f48f49adfa4cdc866)), closes [Keimelion/Keimelion-SDK#69](https://github.com/Keimelion/Keimelion-SDK/issues/69)

### Bug Fixes

* app run CORS before the rate limiter ([#193](https://github.com/Keimelion/Keimelion-API/issues/193)) ([b4f2941](https://github.com/Keimelion/Keimelion-API/commit/b4f294177e5ff1decaff6b21eca2c54dc56e260e))
* GET /v1/public/item-sources/:id/click ignore sources only on deleted lists (KEI-15) ([#154](https://github.com/Keimelion/Keimelion-API/issues/154)) ([bd82abe](https://github.com/Keimelion/Keimelion-API/commit/bd82abea21fe50d61f29f5459e1133e5acce6684)), closes [#153](https://github.com/Keimelion/Keimelion-API/issues/153)
* username already taken answers 409 USERNAME_TAKEN instead of 500 (KEI-270) ([#204](https://github.com/Keimelion/Keimelion-API/issues/204)) ([33c08be](https://github.com/Keimelion/Keimelion-API/commit/33c08be95c99538b2038d9eb651dd65112fcaf69)), closes [Keimelion/Keimelion-SDK#67](https://github.com/Keimelion/Keimelion-SDK/issues/67)

### Miscellaneous Chores

* **deps-dev:** bump @commitlint/config-conventional from 21.2.4 to 21.3.0 ([#180](https://github.com/Keimelion/Keimelion-API/issues/180)) ([05435b9](https://github.com/Keimelion/Keimelion-API/commit/05435b9873bcdc9719390f6651e5629b71599c2a))
* release 1.0.0, breaking changes bump the major version (KEI-279) ([#208](https://github.com/Keimelion/Keimelion-API/issues/208)) ([054043b](https://github.com/Keimelion/Keimelion-API/commit/054043bf0a3f56ac1a7d925ce10e15acfcde9aa7)), closes [#82](https://github.com/Keimelion/Keimelion-API/issues/82) [#83](https://github.com/Keimelion/Keimelion-API/issues/83) [#83](https://github.com/Keimelion/Keimelion-API/issues/83) [#84](https://github.com/Keimelion/Keimelion-API/issues/84)

## [0.2.0](https://github.com/Keimelion/Keimelion-API/compare/v0.1.0...v0.2.0) (2026-11-11)

### Features

* /v1/items multipart image upload on create + update (KEI-154) ([#90](https://github.com/Keimelion/Keimelion-API/issues/90)) ([6a326d6](https://github.com/Keimelion/Keimelion-API/commit/6a326d67a720aabe8b6c068a49ea78f2ad416561))
* /v1/public/waitlist add double opt-in confirmation email and unsubscribe (KEI-166) ([#109](https://github.com/Keimelion/Keimelion-API/issues/109)) ([d372102](https://github.com/Keimelion/Keimelion-API/commit/d37210226fd9809dcd3bb4b4690d1a7e312ee3cd))
* /v1/public/waitlist add waitlist signup endpoint (KEI-138) ([#103](https://github.com/Keimelion/Keimelion-API/issues/103)) ([50450b4](https://github.com/Keimelion/Keimelion-API/commit/50450b452c9ba48ea3b423850f7bcf2039cfaa7b))
* /v1/reports user content reporting + admin moderation (KEI-161) ([#93](https://github.com/Keimelion/Keimelion-API/issues/93)) ([a52c4b5](https://github.com/Keimelion/Keimelion-API/commit/a52c4b504069ff6420e9b68ca61111b9fc870ebb)), closes [#3](https://github.com/Keimelion/Keimelion-API/issues/3)
* /v1/reservations anonymous reservation + owner moderation (KEI-141) ([#91](https://github.com/Keimelion/Keimelion-API/issues/91)) ([e1dbc1c](https://github.com/Keimelion/Keimelion-API/commit/e1dbc1cdc9c1edb03d80f86020139a2101109334))
* list-collaborators ship 2-user collaboration flow (KEI-143) ([#89](https://github.com/Keimelion/Keimelion-API/issues/89)) ([ac19ff8](https://github.com/Keimelion/Keimelion-API/commit/ac19ff871f31c334f5c8790442b6fef0056b5afc))
* src/shared/mail add transactional email sender with provider adapters (KEI-165) ([#105](https://github.com/Keimelion/Keimelion-API/issues/105)) ([76d7949](https://github.com/Keimelion/Keimelion-API/commit/76d7949ae3f1e9a12b273486c916e5e9e53063db))
* src/shared/mail allow the log provider in production and validate mail env at boot (KEI-165) ([#107](https://github.com/Keimelion/Keimelion-API/issues/107)) ([a2185d8](https://github.com/Keimelion/Keimelion-API/commit/a2185d889c37114ff69e3eb77febc088dfe071be)), closes [#105](https://github.com/Keimelion/Keimelion-API/issues/105)

## [0.1.0](https://github.com/Keimelion/Keimelion-API/compare/v0.0.1...v0.1.0) (2026-11-02)

### ⚠ BREAKING CHANGES

* no live admins consume this today, and the Backoffice

### Features

* /admin/items accept categories input (KEI-104) ([#43](https://github.com/Keimelion/Keimelion-API/issues/43)) ([8b25ca5](https://github.com/Keimelion/Keimelion-API/commit/8b25ca57d1bf9d83b6297046e16d40e075638f93))
* /admin/items accept tags input (KEI-108) ([#45](https://github.com/Keimelion/Keimelion-API/issues/45)) ([4613a74](https://github.com/Keimelion/Keimelion-API/commit/4613a74ccd8983ea054195b2b45d07651908f1d4))
* /admin/lists aggregates + GET /admin/lists/:id/items (KEI-110) ([#47](https://github.com/Keimelion/Keimelion-API/issues/47)) ([1b1faf0](https://github.com/Keimelion/Keimelion-API/commit/1b1faf0239de7688e09914367c192742c738d520))
* /admin/lists FX-normalized price aggregation via ?currency (KEI-113) ([#50](https://github.com/Keimelion/Keimelion-API/issues/50)) ([b0715b6](https://github.com/Keimelion/Keimelion-API/commit/b0715b6c7a915d425208741a1edb01132f92b858)), closes [#51](https://github.com/Keimelion/Keimelion-API/issues/51)
* /admin/tags create accepts strict { name, slug } like /admin/categories (KEI-109) ([#46](https://github.com/Keimelion/Keimelion-API/issues/46)) ([34b886c](https://github.com/Keimelion/Keimelion-API/commit/34b886c6e55853e7556ef0d3844a801fa03fa825)), closes [#30](https://github.com/Keimelion/Keimelion-API/issues/30)
* /admin/users allow sort by username (KEI-51) ([#23](https://github.com/Keimelion/Keimelion-API/issues/23)) ([2cf33d4](https://github.com/Keimelion/Keimelion-API/commit/2cf33d43facdf6abdef782c440891eb0e27f8272))
* /feedback endpoint with user context (KEI-114) ([#54](https://github.com/Keimelion/Keimelion-API/issues/54)) ([4f94a12](https://github.com/Keimelion/Keimelion-API/commit/4f94a121ee4c343ad7ff12f5171437cc443a1c5c))
* /list-items + /users multipart image upload (KEI-123) ([#56](https://github.com/Keimelion/Keimelion-API/issues/56)) ([e02fe68](https://github.com/Keimelion/Keimelion-API/commit/e02fe686a06b12afcf33765f62854478489740d0))
* /list-items/:id/reserve + /reservations/:id authenticated reservation flow (KEI-131) ([#61](https://github.com/Keimelion/Keimelion-API/issues/61)) ([22df1d2](https://github.com/Keimelion/Keimelion-API/commit/22df1d21a9a36293cab5f61e47d5641e5c18528c))
* /v1/admin/reservations CRUD + AdminItem/AdminUser enrichments (KEI-133) ([#62](https://github.com/Keimelion/Keimelion-API/issues/62)) ([d367059](https://github.com/Keimelion/Keimelion-API/commit/d367059e2daa2e02c5ea61177fce1e9452e7a458))
* /v1/admin/shops/:id detail endpoint with item sources (KEI-80) ([#34](https://github.com/Keimelion/Keimelion-API/issues/34)) ([c1ed0db](https://github.com/Keimelion/Keimelion-API/commit/c1ed0db73910104b75400c7f4f0f18b8407b5a27))
* /v1/categories CRUD + item-categories N:N + RGPD export (KEI-97) ([#38](https://github.com/Keimelion/Keimelion-API/issues/38)) ([b3561f9](https://github.com/Keimelion/Keimelion-API/commit/b3561f9e94bf23e40eee11fe2550cecd4c6330be))
* /v1/categories migrate to per-entity translations (KEI-102) ([#42](https://github.com/Keimelion/Keimelion-API/issues/42)) ([da271bc](https://github.com/Keimelion/Keimelion-API/commit/da271bc26d5d697c93b2f84efab9029bb57a03ac))
* /v1/items accept tags + categories on create (KEI-106) ([#44](https://github.com/Keimelion/Keimelion-API/issues/44)) ([ebc5bd2](https://github.com/Keimelion/Keimelion-API/commit/ebc5bd22d48b709503d215317dbbe77eb4da8c65))
* /v1/lists tags assignment + RGPD export (KEI-99) ([#40](https://github.com/Keimelion/Keimelion-API/issues/40)) ([835ca4c](https://github.com/Keimelion/Keimelion-API/commit/835ca4cf758c9bdb227d71b61c05f3eae8762a29))
* /v1/lists user-facing CRUD + RGPD lists.csv export (KEI-10) ([#37](https://github.com/Keimelion/Keimelion-API/issues/37)) ([9bf019f](https://github.com/Keimelion/Keimelion-API/commit/9bf019feb35413109e5b615d737d93dab67f8aa9))
* /v1/public/lists/:slug anonymous list read (KEI-130) ([#65](https://github.com/Keimelion/Keimelion-API/issues/65)) ([eeed116](https://github.com/Keimelion/Keimelion-API/commit/eeed1161c3c7cb6f78af9f96ceef61c039652c2e))
* /v1/tags user+admin CRUD + item assignment + RGPD export (KEI-98) ([#39](https://github.com/Keimelion/Keimelion-API/issues/39)) ([a372ac6](https://github.com/Keimelion/Keimelion-API/commit/a372ac6542cb739447c6864ea406a4a9772e0d90))
* /v1/users/me/reservations list caller's active reservations (KEI-132) ([#63](https://github.com/Keimelion/Keimelion-API/issues/63)) ([ec1790c](https://github.com/Keimelion/Keimelion-API/commit/ec1790c8a84db6c879ba459c10d82375cc4d3205))
* add occasion_types table + GET /occasion-types (KEI-11) ([#18](https://github.com/Keimelion/Keimelion-API/issues/18)) ([c33e08d](https://github.com/Keimelion/Keimelion-API/commit/c33e08d336e3b7c8424880fd18cdbaf9523a7764))
* add POST /v1/admin/users admin endpoint to create users (KEI-46) ([#16](https://github.com/Keimelion/Keimelion-API/issues/16)) ([22ca102](https://github.com/Keimelion/Keimelion-API/commit/22ca1029efe0f54f351a9cddd54e7403e02b90f3))
* add shops table + admin CRUD (KEI-73) ([#26](https://github.com/Keimelion/Keimelion-API/issues/26)) ([f6c2f1f](https://github.com/Keimelion/Keimelion-API/commit/f6c2f1fc924f85cdb07c41a620ca66951cbc37ae))
* admin CRUD endpoints for users (KEI-32) ([#3](https://github.com/Keimelion/Keimelion-API/issues/3)) ([00b5855](https://github.com/Keimelion/Keimelion-API/commit/00b5855bcbb5d92479f6aa709b9346f266ad5387))
* admin CRUD for occasion_types with translations (KEI-63) ([#21](https://github.com/Keimelion/Keimelion-API/issues/21)) ([5693e55](https://github.com/Keimelion/Keimelion-API/commit/5693e55f64d41133b3e30970d51f7d5ff0de8a81))
* admin id[eq|in] filters + admin/reservations expose listItem.itemId (KEI-134) ([#64](https://github.com/Keimelion/Keimelion-API/issues/64)) ([9b9d550](https://github.com/Keimelion/Keimelion-API/commit/9b9d550fe292782b3b790ad5718b0e1c39727c25))
* admin items CRUD + item_sources + moderation_status pgEnum (KEI-68) ([#29](https://github.com/Keimelion/Keimelion-API/issues/29)) ([5f4e96d](https://github.com/Keimelion/Keimelion-API/commit/5f4e96d1f66f120fb769f5396a23755343e6db35))
* admin list items endpoint returns item.tags + item.categories (KEI-111 catch-up) ([#49](https://github.com/Keimelion/Keimelion-API/issues/49)) ([1588e0c](https://github.com/Keimelion/Keimelion-API/commit/1588e0ca11ef165c3b6a1008d88287e817ab8f7e))
* admin lists CRUD (KEI-76) ([#30](https://github.com/Keimelion/Keimelion-API/issues/30)) ([55bac0f](https://github.com/Keimelion/Keimelion-API/commit/55bac0fefa9755bf40e34b21e5d5a9158ef1466e))
* admin-lists accept title[ilike] filter (KEI-111 catch-up) ([#48](https://github.com/Keimelion/Keimelion-API/issues/48)) ([7801753](https://github.com/Keimelion/Keimelion-API/commit/7801753abb550018ea0916af92e07a265aa577ae))
* api i18n infra + migrate occasion_types to per-entity translations (KEI-58) ([#20](https://github.com/Keimelion/Keimelion-API/issues/20)) ([0ebf73c](https://github.com/Keimelion/Keimelion-API/commit/0ebf73c352c0270da6d5d9569e0fd2e51b485df8))
* cron job to delete expired JWT tokens (KEI-34) ([#5](https://github.com/Keimelion/Keimelion-API/issues/5)) ([63f8a47](https://github.com/Keimelion/Keimelion-API/commit/63f8a4796afd00b7612fc17c21c8ba78938a91bb))
* cron job to hard-delete inactive users with RGPD audit trail (KEI-33) ([#6](https://github.com/Keimelion/Keimelion-API/issues/6)) ([3ce6438](https://github.com/Keimelion/Keimelion-API/commit/3ce6438bafedeee70af3cc8cd72b9f968dbfeaf2))
* cron/jobs/fx-rates-refresh daily ECB refresh job (KEI-117) ([#53](https://github.com/Keimelion/Keimelion-API/issues/53)) ([5e4b743](https://github.com/Keimelion/Keimelion-API/commit/5e4b74337d651bcfcce25df3aef5a394fc2cc277))
* DELETE /users/me RGPD account deletion (KEI-8) ([#13](https://github.com/Keimelion/Keimelion-API/issues/13)) ([08a18ca](https://github.com/Keimelion/Keimelion-API/commit/08a18cac8fa8160a6dd0e5866906f5f95c5b5873)), closes [#4](https://github.com/Keimelion/Keimelion-API/issues/4) [#5](https://github.com/Keimelion/Keimelion-API/issues/5)
* filters and sort on GET /v1/admin/users (KEI-45) ([#15](https://github.com/Keimelion/Keimelion-API/issues/15)) ([cb98b6c](https://github.com/Keimelion/Keimelion-API/commit/cb98b6c78bfbef1f2cde3c2591eb9e5348b10f13))
* GET /users/me/export RGPD data export (KEI-9) ([#14](https://github.com/Keimelion/Keimelion-API/issues/14)) ([b2efc19](https://github.com/Keimelion/Keimelion-API/commit/b2efc19e597e1fdfff4a45226097e638a14d84a2))
* implement email/password authentication and restructure project… ([#2](https://github.com/Keimelion/Keimelion-API/issues/2)) ([91c09ad](https://github.com/Keimelion/Keimelion-API/commit/91c09ad6000c61bd9d06c4d42ae855c4e853c4e0))
* item_sources unique shop constraint + 409 CONFLICT (KEI-95) ([#36](https://github.com/Keimelion/Keimelion-API/issues/36)) ([38ea403](https://github.com/Keimelion/Keimelion-API/commit/38ea403d35f7b3cd611f637f9c7e57399bc0baf1))
* items + item_sources + list_items CRUD (KEI-12) ([#24](https://github.com/Keimelion/Keimelion-API/issues/24)) ([6a1b3c6](https://github.com/Keimelion/Keimelion-API/commit/6a1b3c6ec64d084426e80b7d62f6c7b9267466fc))
* operator-based generic filter framework for list endpoints (KEI-49) ([#27](https://github.com/Keimelion/Keimelion-API/issues/27)) ([0a52152](https://github.com/Keimelion/Keimelion-API/commit/0a5215209aebcf5744af2a1d3aa776781543b312))
* POST /auth/forgot-password & POST /auth/reset-password (KEI-5) ([#7](https://github.com/Keimelion/Keimelion-API/issues/7)) ([967b1e0](https://github.com/Keimelion/Keimelion-API/commit/967b1e09899de086562791f86fe835c629aad42a))
* POST /auth/logout with JWT token whitelist (KEI-28) ([#4](https://github.com/Keimelion/Keimelion-API/issues/4)) ([ca59527](https://github.com/Keimelion/Keimelion-API/commit/ca5952753f866eaf7a345e41c43fc56b826ee573))
* POST /users/me/change-password with atomic token revocation (KEI-27) ([#8](https://github.com/Keimelion/Keimelion-API/issues/8)) ([55ceba8](https://github.com/Keimelion/Keimelion-API/commit/55ceba8b8337ca92700f2839978d6e8163276105))
* POST /v1/auth/refresh with refresh token rotation (KEI-26) ([#9](https://github.com/Keimelion/Keimelion-API/issues/9)) ([6e6ac42](https://github.com/Keimelion/Keimelion-API/commit/6e6ac42f0fb6660ec6526ba78b07f8a6e55ba394))
* revoke user tokens on admin role change (KEI-47) ([#17](https://github.com/Keimelion/Keimelion-API/issues/17)) ([3fe787e](https://github.com/Keimelion/Keimelion-API/commit/3fe787ecfab8448facbc7b6f1a24ff4648eec4f9))
* set up Drizzle ORM with users schema, migrations, and seed scripts ([#1](https://github.com/Keimelion/Keimelion-API/issues/1)) ([8e3cdb7](https://github.com/Keimelion/Keimelion-API/commit/8e3cdb737632bac77513dfb6fe32ed0839ad660d))
* users default_currency_code preference + admin FX default resolution (KEI-118) ([#52](https://github.com/Keimelion/Keimelion-API/issues/52)) ([f57e76c](https://github.com/Keimelion/Keimelion-API/commit/f57e76c8885f9248c3c7d360c64527fa769173ba))
* validation.ts expose Zod issues in metadata (KEI-94) ([#35](https://github.com/Keimelion/Keimelion-API/issues/35)) ([39efb1f](https://github.com/Keimelion/Keimelion-API/commit/39efb1fad42f1a91cdbc8ae5be2a5d8904bbaa0f))

### Bug Fixes

* /admin/items expose uploaded image via image_id FK (KEI-149) ([#81](https://github.com/Keimelion/Keimelion-API/issues/81)) ([68dc3fa](https://github.com/Keimelion/Keimelion-API/commit/68dc3faa720820e5bf40e914c110011589c559f2)), closes [#2](https://github.com/Keimelion/Keimelion-API/issues/2)
* admin/{users,lists/:id/items} load avatarImage + image JOINs (KEI-124) ([#67](https://github.com/Keimelion/Keimelion-API/issues/67)) ([8b6d4f4](https://github.com/Keimelion/Keimelion-API/commit/8b6d4f43eae4548e7123271b2cc827796ca5e698))
* app dev-only serveStatic mount for /uploads/* (KEI-124) ([#68](https://github.com/Keimelion/Keimelion-API/issues/68)) ([d8adcbe](https://github.com/Keimelion/Keimelion-API/commit/d8adcbe36153088e2354d1794f10e4d27e58a131)), closes [#67](https://github.com/Keimelion/Keimelion-API/issues/67) [#67](https://github.com/Keimelion/Keimelion-API/issues/67)
* app override CORP to cross-origin on /uploads/* (KEI-124) ([#69](https://github.com/Keimelion/Keimelion-API/issues/69)) ([9e675c5](https://github.com/Keimelion/Keimelion-API/commit/9e675c59af5526eb883b9ce1073e0e84ce4306e1)), closes [#68](https://github.com/Keimelion/Keimelion-API/issues/68)
* db/migrations remove explicit transactions rejected by postgres.js ([#51](https://github.com/Keimelion/Keimelion-API/issues/51)) ([d96ff9d](https://github.com/Keimelion/Keimelion-API/commit/d96ff9d04d2df90ab513bad628e8b4a94915df4d))

## 0.0.1 (2026-04-03)


### Bug Fixes

* run vitest in single-pass mode in pre-commit hook ([f0ec024](https://github.com/Keimelion/Keimelion-API/commit/f0ec024bce3191fea199e008a7f66e95a0848d16))


### Features

* project foundation with health endpoint and tooling ([0747e64](https://github.com/Keimelion/Keimelion-API/commit/0747e646dfa3e4e6675d5019d39ff7087030a54c))
