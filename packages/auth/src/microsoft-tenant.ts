const SHARED_TENANTS = new Set(["common", "organizations", "consumers"]);

export function requireOwnMicrosoftTenant(value: string | undefined): string {
	const tenant = value?.trim();

	if (!tenant || SHARED_TENANTS.has(tenant.toLowerCase())) {
		throw new Error(
			"MICROSOFT_TENANT_ID must be the GUID of your own tenant when Microsoft sign-in is configured.",
		);
	}

	return tenant;
}
