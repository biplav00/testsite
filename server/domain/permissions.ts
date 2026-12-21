export const ROLES = ['customer', 'admin', 'support', 'warehouse'] as const;
export type Role = (typeof ROLES)[number];

const PERMISSIONS = {
  'products:write': ['admin'],
  'orders:read': ['admin', 'support', 'warehouse'],
  'orders:ship': ['admin', 'warehouse'],
  'orders:cancel': ['admin', 'support'],
  'returns:decide': ['admin', 'support'],
  'chat:answer': ['admin', 'support'],
  'reports:read': ['admin'],
  'users:manage': ['admin'],
} satisfies Record<string, Role[]>;

export type Permission = keyof typeof PERMISSIONS;
export const can = (role: Role, permission: Permission) => (PERMISSIONS[permission] as Role[]).includes(role);
export const permissionsOf = (role: Role) => (Object.keys(PERMISSIONS) as Permission[]).filter((p) => can(role, p));
