ALTER TABLE users ADD COLUMN first_name TEXT;
ALTER TABLE users ADD COLUMN last_name TEXT;

UPDATE users
   SET first_name = CASE
         WHEN instr(trim(display_name), ' ') > 0 THEN substr(trim(display_name), 1, instr(trim(display_name), ' ') - 1)
         ELSE trim(display_name)
       END,
       last_name = CASE
         WHEN instr(trim(display_name), ' ') > 0 THEN trim(substr(trim(display_name), instr(trim(display_name), ' ') + 1))
         ELSE ''
       END
 WHERE trim(display_name) != '';
