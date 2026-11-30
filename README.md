# SOC V1.0.0
Only for the new SOC repository and soc-applications Firebase project. Never use these rules in blp-checks.

1. In new Firebase Realtime Database > Rules, paste database.rules.json and Publish. If there are existing unrelated rules, preserve them instead of replacing them.
2. In Authentication > Users, add an approved user with email and temporary password. Copy the UID. In Realtime Database > Data create soc/users/<UID>/role with string value manager or employee. Console administrator only. No public self registration in the app; accounts without roles cannot read or write requests.
3. Upload index.html, style.css and the supplies directory (with index.html and app.js) to the root of the SOC GitHub repository. Do not upload backups or credentials. Enable Pages on main / root. The database rules file is for Firebase console, not necessary for Pages.
4. Open https://mercerltrimet.github.io/SOC/ and test with dummy data. Test a manager and employee in separate browser sessions, check live updates, receiving, archive, reopen and access denial. Verify data remains after refreshing. Do not use actual workplace data until IT approval and testing.

Records use Firebase push IDs, not sequential IDs. History groups exact item names ignoring whitespace and case. Receipts represent full quantities only. Records are never deleted by the app. Last update metadata is stored, not a full audit trail. Dates use Pacific time. No Firebase live integration test was performed by the author. Firebase rules are proposed for an empty dedicated project and must be tested before production.
