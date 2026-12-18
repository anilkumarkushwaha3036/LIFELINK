# LIFELINK mobile integration map

Pre-implementation review of the sibling Vite app, Express server, controllers, middleware, models, PulseEngine and Twilio service. The app uses the supplied origin `http://13.201.19.147` for REST, uploads and Socket.IO v4. Paths below include /api unless stated. IDs and dates on the wire are strings (Mongo ObjectId and ISO timestamps). Errors generally include a message. The client must tolerate unavailable data and non-JSON failures.

## Accounts and access

- POST /auth/login takes JSON {role,password,email} for donor/admin or {role,password,hospitalLicense} for hospital. Login returns {_id,role,name,verificationStatus,token}. Use the returned role. Unverified hospitals get 403. No admin self-registration.
- POST /auth/register takes multipart {role,name,password,phone,latitude,longitude}. Hospital adds hospitalLicense. Donor adds email, bloodGroup, verificationMethod (Offline or Upload) and, for Upload, verificationDocument (one JPG, PNG or PDF, max 5 MiB). Coordinates become a 2dsphere-indexed GeoJSON Point [longitude,latitude]. 201 returns the login shape. Upload with file yields Pending Document, otherwise Unverified. Return to sign-in and require approval for hospital access.
- All other endpoints require Authorization Bearer JWT (30 days, user ID, no refresh endpoint). 401 on protected access ends the session. Admin and hospital routes require their own roles. GET /donor/profile uses protect alone and returns the signed-in User minus password. Fields include _id, role, name, phone, email or hospitalLicense, location, bloodGroup, verificationStatus, verificationMethod, verificationDocument, isAvailable, timestamps, metrics {totalPingsReceived,pingsResponded,requestsAccepted,avgResponseTimeSeconds,reliabilityScore}. PUT /donor/availability only for verified donors flips the flag and returns {message,isAvailable}. Never replay a toggle.
- Review documents via /uploads/<encoded basename> at the origin, outside /api. The API can return an absolute server file path. Do not expose that path or retain documents in mobile state after sign-out.

## Hospital

- GET /hospital/pending-donors returns User[] (Unverified or Pending Document, newest first). PUT /hospital/verify-donor/:donorId returns {message,donor}. Use the message and refresh. No hospital rejection.
- POST /hospital/request JSON {bloodGroupRequired,urgency,timeConstraintMinutes,currentRadiusKm} returns 201 Request. Defaults High, 2 minutes, 3 km. Urgencies Normal, High, Critical. Only one matchedDonor per request. Units have no wire field. Never simulate a multi-unit order with multiple broadcasts.
- GET /hospital/stats returns {totalDonorsNearby,recentRequests,gridStatus}. Count is verified donors within 25 km, regardless of availability or compatibility. Last five requests only. A Request includes _id,hospitalId,bloodGroupRequired,urgency,status (Searching, Matched, Failed, Fulfilled),currentRadiusKm,escalationLevel,timeConstraintMinutes,notifiedDonors[{donorId,status,timeTakenSeconds}],matchedDonor,createdAt,updatedAt. No general donor map, exact distances or request-by-ID route.

## Super admin

- GET /admin/pending-hospitals and /admin/pending-donors return User[] without passwords for pending registration review. PUT /admin/approve-hospital/:id and /admin/approve-donor/:id verify. DELETE /admin/reject-hospital/:id and /admin/reject-donor/:id permanently delete the account. All return {message}.
- GET /admin/grid-stats returns {stats:{totalDonors,totalHospitals,totalRequests,activeEmergencies},demandTrends:[{_id,totalRequests}],supplyStats:[{_id,donorCount}],hospitalActivity:[{_id:{_id,name},count}],activityStream:Request[]}. Counts cover the grid, verified accounts, all requests and searching requests respectively. Group IDs are blood groups. Top five hospitals and eight latest requests with hospitalId populated. No sector/stock feed.
- GET /admin/bridge-suggestions returns [] or a preset proposal for real hospitals [{_id,fromHospitalId,fromHospital,toHospitalId,toHospital,bloodGroup,units,priority,reason}]. Require confirmation, no claim of measured shortage. POST /admin/create-bridge {fromHospId,toHospId,bloodGroup,units} returns 201 {_id,fromHospitalId,toHospitalId,bloodGroup,units,status,initiatedBy,createdAt,updatedAt}. Initial status Pending. No list, deduplication or progression endpoint.

## Socket.IO and delivery

Rejoin after every connect. Room joins use the signed-in role's ID directly. No event replay, socket auth handshake or general notification history is implemented by the server.

- Donor emits join_grid(userId), receives grid_status {status,userId}, donor_status_updated {verificationStatus,message}, emergency_override_alert {requestId,bloodGroup,donorBloodGroup,distanceStr,timeConstraintMinutes,escalationLevel}. distanceStr is the search radius. Hospital, exact distance and urgency are absent. A local decline has no server event. Emit accept_emergency {requestId,donorId,timeTaken} in seconds once. Server replies emergency_accepted_success or emergency_accepted_failed {message} without request ID. Serialize attempts, handle uncertain delivery, refresh profile. No completed donation endpoint.
- Hospital emits hospital_join(hospitalId), receives hospital_status_updated {verificationStatus,message}, pulse_update {status?,radius,level,expiryTime?,notifiedCount?} without request ID (expiryTime in epoch ms), match_found {requestId,donorId,name,phone,bloodGroup,timeTaken}, request_failed {requestId} and incoming_bridge/outgoing_bridge with a BridgeRequest. Hospital confirm_match {requestId} sets Fulfilled with no acknowledgement. Require explicit arrival confirmation and recheck stats.
- Admin emits admin_join() and receives grid_activity {type,requestId,timestamp,hospitalName?,bloodGroup?,radius?,level?,donorName?}. Types EMERGENCY_BROADCAST, EMERGENCY_MATCHED, EMERGENCY_FAILED, EMERGENCY_FULFILLED. Reconcile with HTTP.
- PulseEngine alone owns clinical compatibility, availability/verification filtering, geospatial proximity, exclusion of prior recipients, reliability ranking, timed escalation (default 3 → 10 → 25 km), reconciliation and atomic Searching → Matched. Acceptance affects donor metrics and availability. Twilio attempts SMS server-side when configured. No voice API, delivery logs, device-token registration, push sender or missed-alert query. No simulation.

## Screen and interaction plan

- Replace Vite landing, login and registration routes with a single role selector and sign-in, plus focused donor/hospital registration with explicit GPS capture and document picker. Omit promotional navigation and unused AuthPortal test defaults.
- Donor opens on availability and live requests. Prioritize alerts across tabs, deliberate responses, actual acknowledgements, local history and profile metrics.
- Hospital opens on emergency creation and current requests. Use short clinical choices, actual event and request status, verification queue and bridge notices. Keep any units note explicitly local.
- Admin opens on activity and group comparisons, with verification and transfers. Omit static heatmaps, fake rates and placeholder navigation.
- Shared dark graphite surfaces, high-contrast text, red primary action, green status with labels, consistent icons, 48 dp targets, short lists, safe insets, keyboard-aware forms, bottom navigation and Android back. Use bounded, labelled device history only where appropriate.

## Android background constraints

Ask for [notification permission](https://developer.android.com/develop/ui/compose/notifications/notification-permission) in context on Android 13+. A local notification can only announce an event the running app receives. [Doze and App Standby](https://developer.android.com/training/monitoring-device-state/doze-standby) can suspend network access. [Foreground service start restrictions](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start) also apply. A persistent socket cannot guarantee delivery after suspension or process death. Reliable remote alerts would require an authorized push sender and per-device registration, e.g. [high-priority user-visible FCM](https://firebase.google.com/docs/cloud-messaging/android/message-priority). These contracts do not exist here. Keep existing SMS behavior, rejoin and refresh available data on resume, and never advertise guaranteed delivery.
