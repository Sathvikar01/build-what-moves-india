# Bengaluru Smart Waste

## Home

The Bengaluru street illustration sits beside the two resident actions. The collection map includes the simulated vehicle, numbered stops and depot. The three workspace links open the matching demo role at sign-in. Use sample data for all demonstrations.

![Home on desktop](docs/home.jpg)

## Operations

BBMP puts the map beside the priority queue or stop sequence. The Vehicle routes tab shows the current plan, distance including return, remaining time and unassigned work. Open any stop for the dispatch explanation. A separate replay cursor lets reviewers pause and scrub through a plan without moving the live truck.

![Vehicle routes with local street map](docs/vehicle-routes.jpg)

## Field work

Collectors and citizens use a task column and a sticky map. Below 940 px the map sits above the tasks. The collector records arrival, collection or blocked access. The proof form follows the serviced report as the vehicle moves on.

## Visual rules

- Use the tokens in `app/styles/tokens.css` for ink, neutral surfaces, green actions, borders and focus. Keep detail text at a readable contrast on light backgrounds.
- Use DM Sans for Latin and Noto Sans Kannada for Kannada. Both load locally. Use tabular numerals for distances and estimates.
- Number route stops in both map and list order. Use solid blue for the current leg, periwinkle for future legs, dashed grey for travelled road and D for the depot.
- Keep the map location list keyboard accessible. Preserve the local road overlay when remote tiles fail. Respect reduced motion by placing the truck directly at reported positions and opening replay paused.
