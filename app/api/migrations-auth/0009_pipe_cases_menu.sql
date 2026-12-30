-- "PipeCases": pipe inspections. The key must match ui/src/menu.jsx exactly.
INSERT INTO "menus" (id, name, label, "menuGroup", "sortOrder", "isPublic", "isActive", "mtId1", "recordCreatedDate", "recordModifiedDate")
SELECT encode(gen_random_bytes(12), 'hex'), 'PipeCases', 'Pipe inspections', '', 15, true, true, '*', now(), now()
WHERE NOT EXISTS (SELECT 1 FROM "menus" WHERE name = 'PipeCases');

-- The sample form is not part of this app.
UPDATE "menus" SET "isPublic" = false, "isActive" = false WHERE name = 'Tasks';
