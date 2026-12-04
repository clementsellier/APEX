-- Le rôle ADMIN devient CLIENT_ADMIN (administrateur d'un client) ; nouveau rôle SUPER_ADMIN.
-- Migration séparée : une valeur ajoutée à un enum n'est utilisable qu'une fois la transaction validée.
ALTER TYPE "Role" RENAME VALUE 'ADMIN' TO 'CLIENT_ADMIN';
ALTER TYPE "Role" ADD VALUE 'SUPER_ADMIN';
