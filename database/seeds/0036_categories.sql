-- Seed categories for migration 0036: the twelve broad categories of ADR 0026 (decision 3).
-- FROZEN: never edit this file. To change categories, add a new seed file and a new migration.
-- `name` is the English fallback; display names come from i18n keyed by `code` (§6.2).
-- `icon` is the coolicons Duotone name of ui-spec 7.3; the web maps it to its own icon set.
-- `asks_level`: ui-spec 7.3, owner 2026-12-23. Pilot categories: Sports and Tabletop Games.

INSERT INTO categories (id, code, name, is_outdoor, is_pilot, asks_level, icon, sort_order) VALUES
('6a1f6a4b-f2aa-4712-8d23-d405e03c7266', 'sports', 'Sports', false, true, true, 'trophy', 10),
('3a1bae8a-1a2d-4098-93e9-a24e0de77ed6', 'tabletop-games', 'Tabletop Games', false, true, true, 'dice', 20),
('78e964e2-ae0f-42b6-b69f-0e3d92bfa074', 'video-games', 'Video Games', false, false, true, 'gamepad', 30),
('78892533-0541-47e2-989d-568e406cf5a5', 'outdoor-adventure', 'Outdoor & Adventure', true, false, true, 'mountain', 40),
('8b9f3724-7049-487a-85f4-3d4a0a575e24', 'fitness-wellness', 'Fitness & Wellness', false, false, true, 'dumbbell', 50),
('72d6bda6-575c-4f08-a8ef-800a59dfae6d', 'music-performance', 'Music & Performance', false, false, true, 'music-notes', 60),
('a01a6e87-0434-484b-9018-19bf1476b32b', 'arts-crafts', 'Arts & Crafts', false, false, true, 'palette', 70),
('975bbe7b-94c9-4fd6-af3e-6e4ea78617b9', 'food-drink', 'Food & Drink', false, false, false, 'utensils', 80),
('b9b21dff-6837-4f92-a931-6c7ae73c3e0d', 'learning-workshops', 'Learning & Workshops', false, false, true, 'graduation-cap', 90),
('1cc40f73-d4cb-4a1f-a5b3-f6bd15a540f7', 'social-meetups', 'Social & Meetups', false, false, false, 'users', 100),
('1c5c5660-59b2-4324-82b7-eec81088b76d', 'volunteering', 'Volunteering', false, false, false, 'hand-heart', 110),
('a705abad-afdb-447d-88e6-2fd6a59260c8', 'culture-trips', 'Culture & Trips', false, false, false, 'building-arch', 120);
