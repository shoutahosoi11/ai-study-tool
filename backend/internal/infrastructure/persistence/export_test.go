package persistence

// The HTTP tests are in persistence_test, because the router imports this package.
var (
	OpenFollowIntegrationDB   = openFollowIntegrationDB
	ApplyIntegrationMigration = applySocialQueueMigration
)
