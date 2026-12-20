# Bengaluru Smart Waste

Residents request collection, submit photographed reports and confirm cleanup. Operations staff review reports and bin readings, assign a truck and publish a feasible round. Collectors record progress and submit evidence.

The service covers the Mahadevapura street extract. It supports one active round at a time. Open requests remain in PostgreSQL until handled. New accounts start with resident permissions. Staff access requires administrator verification.

The homepage shows coverage. Resident dashboards show only the account's own jobs and field bin readings. Collectors receive their assigned stops during a published round. Operations staff manage the queue and can transfer an assignment. Dispatch uses position updates from collectors. A route preview cannot write movement, service or evidence.

See [deployment and operations](README.md) for current capabilities and limitations and [interface conventions](DESIGN.md) for map behaviour.
