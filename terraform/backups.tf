# Backups — off-site storage for things that live outside this project
# (currently: event photos).

# ---- Photo backup ----------------------------------------------------------
#
# Off-site copy of the event photos. ARCHIVE is the cheapest class
# (~$0.0012/GB/month) but bills every object for at least 365 days and charges
# per GB to read it back. That fits immutable originals that are written once
# and only read in a disaster. If the backup tool turns out to be a
# deduplicating one that prunes/rewrites its chunk files (restic, Kopia,
# Hyper Backup, …), switch to NEARLINE/COLDLINE.
resource "google_storage_bucket" "photo_backup" {
  name                        = "kulturspektakel-foto-backup"
  location                    = local.region
  storage_class               = "ARCHIVE"
  uniform_bucket_level_access = true
  public_access_prevention    = "enforced"

  lifecycle {
    prevent_destroy = true
  }
}

# Identity the backup job will authenticate as. Deliberately has no key and no
# bucket role yet: both depend on the backup tool (JSON key vs HMAC key;
# upload-only vs delete permission for pruning tools), which isn't chosen.
resource "google_service_account" "photo_backup" {
  account_id   = "photo-backup"
  display_name = "Photo backup uploader"
  depends_on   = [google_project_service.apis]
}
