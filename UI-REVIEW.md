# Responsive cleanup
Consolidates the five previous draft PRs into one review branch with canonical routes, shared navigation, shorter visible copy, collapsible release scenarios and responsive grids. Source, uncertainty, proxy and stale-data notices remain. Optional paid feeds remain optional.

Before merge: npm ci, npm test, npm run build; verify each public route and admin page at 320/375/390/768/1024/1440/1920 CSS px, landscape, 200% zoom, both themes; test menu/Escape/keyboard focus, back/forward, legacy hashes, long data, empty and stale feeds, chart resizing, table scrolling and forms. Device testing and full build have not been executed in this connector environment.
