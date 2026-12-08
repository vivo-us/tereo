// The 0.x migration chain, as a 0.10.0 database recorded it in
// `_prisma_migrations`: each migration's name and the checksum Prisma stored
// (SHA-256 hex of its migration.sql). The files themselves are gone; `adopt-baseline`
// recognizes a database by these names. Removed together with it in 2.0.

export const LEGACY_CHAIN: ReadonlyArray<{ name: string; checksum: string }> = [
  {
    name: "20261013000000_init",
    checksum:
      "83139fe2c7c020b53966a7eb849fbb224d214c7471ff4b42c87ba280dd09de16",
  },
  {
    name: "20261015120000_client_consent_required",
    checksum:
      "9e4a74a0909d555c0dd0ae804ead9b5deed962f00082a2b87fce429f09815a26",
  },
  {
    name: "20261015130000_provisioning",
    checksum:
      "58c8e92f06cb24aff2d58f2920daeffd99bd43c9e2dd9f739ef22a955d3c7a76",
  },
  {
    name: "20261016120000_declarative_provisioning",
    checksum:
      "96530dbc56a0dbf223d6225f38786b129b32932540f7cd5b59ed201d58285a6e",
  },
  {
    name: "20261016150000_vanquished_gaps_2",
    checksum:
      "301b77406188a58daf0a6cac1c2764efb5b0790dfaf98e0e3396f875d8ad8db6",
  },
  {
    name: "20261019120000_retired_secret_hashes",
    checksum:
      "c64c9465e1829795e425b8a04482e053a7330dcb2ed219b84ac573df4da885a2",
  },
  {
    name: "20261020100000_object_version_noncurrent_since",
    checksum:
      "a5371011a9c0549d1e6b80138b8b48d88045fbf9fc6581170923d7a78b44bbf6",
  },
  {
    name: "20261020200000_bucket_owner",
    checksum:
      "c8a1c64e4344f01590ddf5552efa9bfbb382d57aa95bdb53d21f7d339c966d2e",
  },
  {
    name: "20261020300000_files_write_integrity",
    checksum:
      "31d1c826dca8c7ebae78a0b762ac20f3203b7aeba1e5e6fefe8782dbea5b3907",
  },
  {
    name: "20261021120000_drop_refresh_token_prefix",
    checksum:
      "ebd31d81787936ed45ce888013586c6db17a77de167f9c3587211155ea3e4a37",
  },
  {
    name: "20261021195819_pending_identity_links",
    checksum:
      "33e6a96af26d1198d4652c28c3669274036924e9cdb1401fbea873633ee16b92",
  },
  {
    name: "20261021200000_user_session_idle",
    checksum:
      "5b5b2583243d40d8269d073b2a599bd1e7eb3c8e605bec06ff3d40a8575d175b",
  },
  {
    name: "20261021220000_login_step_provider",
    checksum:
      "d2cdda081d374f8297e462c471bb5ca050aa0e5054f2867577f6da6b6c768f61",
  },
  {
    name: "20261102183412_user_rate_limit",
    checksum:
      "e53b5ad0d2f52257f3a03d21f2ba80fe4e668972f6cdb659d5b8267e0a4347b6",
  },
  {
    name: "20261106141013_guest_users",
    checksum:
      "2e2847425c3973e7164442f325a28a12ac72becd55bd02c311883a5073b1b0cd",
  },
  {
    name: "20261107165033_client_branding",
    checksum:
      "5adc5366640dc9e67a233b82c6a3174351fbbfb1ec17c94c12256b7519f26757",
  },
  {
    name: "20261108120000_user_links",
    checksum:
      "656647aa2a3097e00540357d3aa41a7e4f80f7e54446c4c6cb7f4ffd4e7906da",
  },
  {
    name: "20261108164929_groups",
    checksum:
      "a8ac2a10e787d3765781f7c003cbd781f1959803adcc3ecbe6f730e3d74e68e1",
  },
  {
    name: "20261111203555_scim",
    checksum:
      "9bb7a494277650a5171d93a400f27e090abe230af9b0b3989ca5fc98eaab4073",
  },
  {
    name: "20261112181550_scim_groups",
    checksum:
      "b078a084a24e600c4e4ec3a576c2af7d01ad0a6967ada4867bc39c8845f8054a",
  },
  {
    name: "20261116155054_client_live_events",
    checksum:
      "da4aefe28aa8fee9f6d84c387bc0a69c5508bc9fc3b8d07176f751c701f77b68",
  },
  {
    name: "20261119190813_user_reports_to",
    checksum:
      "df95d6a8490c60a60320c9970e3feb2fd23ad43cf95e2fef41d7e7a328f32442",
  },
  {
    name: "20261202120000_core_idempotency_records",
    checksum:
      "7eebbcacc1b8f1eaca6ac7f9f598b90624aad737652072ff60b531a9d69d9221",
  },
  {
    name: "20261202120001_rename_core_permissions",
    checksum:
      "a50620a45005c2a95b87015842766dcfde5243f5fc6f657bdf040577e94bd49b",
  },
  {
    name: "20261202140000_rename_core_event_types",
    checksum:
      "040fe06ef0422f269ef592a1fd8558045737db38aa31d352039d173195808963",
  },
  {
    name: "20261202140100_rename_core_buckets",
    checksum:
      "6a53dc6fb6da2fcc804629888492af9ca08622caa8e0150095d42e5ff5256520",
  },
  {
    name: "20261203120000_snake_case_enum_types",
    checksum:
      "d9a8779c73de15bb0c4235170f211d0ce3ab01552714030a6e087d5c14d31b33",
  },
  {
    name: "20261207185401_archive_request_creator_required",
    checksum:
      "e7df6510b3efe88b791b01fb1a7570e0ecc41b6d741fc4a088a0d0ba3b944826",
  },
  {
    name: "20261207185507_organization_invites",
    checksum:
      "fc6f427fa695d1a7870621c2d936bbb9a6af2bbdf82b48e72e62aa5bbe438b40",
  },
  {
    name: "20261207185820_webhook_secret_hint_required",
    checksum:
      "521d0f550431852d2618ecdfb85589199118dffe1a51abf9e9238fa7076db626",
  },
  {
    name: "20261207190221_multipart_parts_always_bound",
    checksum:
      "d71a2b7718d744499662d5aded75dad56a9576c3b7e4dee0a6a1455825559665",
  },
  {
    name: "20261207191009_audit_entity_name_1024",
    checksum:
      "7a2c8571c16fb21e4b99c886b4008efa7ba68bb9027e522a3600d65d5f542a0c",
  },
  {
    name: "20261207193733_lowercase_webhook_statuses",
    checksum:
      "0d335c7313ff826c890e997cfe57ecd9584f5b2f03c0ebfd74f529faa1faeeb8",
  },
  {
    name: "20261207203329_rename_historical_file_event_types",
    checksum:
      "9e570c5aaef67808257ae6f5b0f17383792cbd44077d358fddbb52f1102253d4",
  },
  {
    name: "20261207203428_organization_invites_pending_email_idx",
    checksum:
      "78b0ecb6cce67eb6138263adac4b33cf979593b17ff90e2da9d02ede06338bcb",
  },
  {
    name: "20261207211429_invite_email_notification",
    checksum:
      "d1c2d1d332bea3b8aa1877916bb64271d2b284a49104f9c9184be22a53f393ba",
  },
];
