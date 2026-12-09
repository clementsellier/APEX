import { SuperNav } from "./super-nav";

// Espace super admin : chaque page vérifie elle-même le rôle SUPER_ADMIN.
export default function SuperLayout({ children }: LayoutProps<"/super">) {
  return (
    <div className="flex flex-col gap-8">
      <SuperNav />
      {children}
    </div>
  );
}
