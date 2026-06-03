#![no_std]

use soroban_sdk::{
    contract, contracterror, contractimpl, contracttype, symbol_short, Address, Bytes, BytesN,
    Env, String, Vec,
};

// ---------- Data types ----------

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BombRecord {
    pub creator: Address,
    pub canvas_hash: BytesN<32>,
    pub created_at: u64,
    pub layer_count: u32,
    pub tip_total: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LayerRecord {
    pub contributor: Address,
    pub canvas_hash: BytesN<32>,
    pub created_at: u64,
}

/// A folded canvas: a sequential exquisite-corpse where each panel is sealed
/// (committed) blind and only unfolds (reveals) once the fold is shut.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FoldRecord {
    pub creator: Address,
    pub panel_count: u32,     // total panels in the figure (head/torso/legs = 3)
    pub committed_count: u32, // panels sealed so far (also the next panel index)
    pub revealed_count: u32,  // panels unfolded so far
    pub reveal_at: u64,       // time-lock; 0 = unlock as soon as the fold is shut
    pub created_at: u64,
}

/// One sealed panel. `commitment` binds + hides the body; `seam_hash` is the
/// public connector strip the next artist draws from (selective disclosure).
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Panel {
    pub index: u32,
    pub contributor: Address,
    pub commitment: BytesN<32>,   // sha256(content_hash || salt) — binding + hiding
    pub seam_hash: BytesN<32>,    // hash of the public seam strip (minimal disclosure)
    pub committed_at: u64,
    pub revealed: bool,
    pub content_hash: BytesN<32>, // the real panel hash; zero until revealed
}

#[contracttype]
#[derive(Clone)]
pub enum DataKey {
    Admin,
    Bomb(String),                  // bomb UUID -> BombRecord
    BombLayers(String),            // bomb UUID -> Vec<LayerRecord>
    TipBalance(Address),           // address -> accumulated tips (i128)
    BombCount,                     // total bombs registered
    Fold(String),                  // bomb UUID -> FoldRecord
    FoldPanel(String, u32),        // (bomb UUID, panel index) -> Panel
}

// ---------- Errors ----------

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum ContractError {
    AlreadyInitialized = 1,
    NotInitialized = 2,
    BombAlreadyRegistered = 3,
    BombNotFound = 4,
    Unauthorized = 5,
    InvalidAmount = 6,
    MaxLayersReached = 7,
    FoldAlreadyExists = 8,
    FoldNotFound = 9,
    FoldFull = 10,          // every panel already sealed
    FoldNotShut = 11,       // cannot reveal until all panels are committed
    PanelNotFound = 12,
    PanelAlreadyRevealed = 13,
    RevealTooEarly = 14,    // time-lock has not elapsed
    InvalidReveal = 15,     // preimage does not match the commitment
}

// ---------- Contract ----------

#[contract]
pub struct LovebombContract;

const MAX_LAYERS: u32 = 20;
const MAX_PANELS: u32 = 8;

#[contractimpl]
impl LovebombContract {
    /// Initialize the contract with an admin address.
    pub fn initialize(env: Env, admin: Address) -> Result<(), ContractError> {
        if env.storage().instance().has(&DataKey::Admin) {
            return Err(ContractError::AlreadyInitialized);
        }
        env.storage().instance().set(&DataKey::Admin, &admin);
        env.storage().instance().set(&DataKey::BombCount, &0u32);
        env.storage().instance().extend_ttl(100, 518400);
        Ok(())
    }

    /// Register a new lovebomb on-chain. Creator must sign.
    pub fn register_bomb(
        env: Env,
        creator: Address,
        bomb_id: String,
        canvas_hash: BytesN<32>,
    ) -> Result<(), ContractError> {
        creator.require_auth();

        let key = DataKey::Bomb(bomb_id.clone());
        if env.storage().persistent().has(&key) {
            return Err(ContractError::BombAlreadyRegistered);
        }

        let record = BombRecord {
            creator: creator.clone(),
            canvas_hash,
            created_at: env.ledger().timestamp(),
            layer_count: 0,
            tip_total: 0,
        };

        env.storage().persistent().set(&key, &record);
        env.storage().persistent().extend_ttl(&key, 100, 518400);

        // Initialize empty layers vector
        let layers_key = DataKey::BombLayers(bomb_id.clone());
        let empty_layers: Vec<LayerRecord> = Vec::new(&env);
        env.storage().persistent().set(&layers_key, &empty_layers);
        env.storage().persistent().extend_ttl(&layers_key, 100, 518400);

        // Increment total count
        let count: u32 = env.storage().instance().get(&DataKey::BombCount).unwrap_or(0);
        env.storage().instance().set(&DataKey::BombCount, &(count + 1));
        env.storage().instance().extend_ttl(100, 518400);

        env.events().publish(
            (symbol_short!("bomb"), symbol_short!("register")),
            (creator, bomb_id),
        );

        Ok(())
    }

    /// Add a contribution layer to an existing bomb. Contributor must sign.
    pub fn add_layer(
        env: Env,
        contributor: Address,
        bomb_id: String,
        canvas_hash: BytesN<32>,
    ) -> Result<u32, ContractError> {
        contributor.require_auth();

        let bomb_key = DataKey::Bomb(bomb_id.clone());
        let mut record: BombRecord = env
            .storage()
            .persistent()
            .get(&bomb_key)
            .ok_or(ContractError::BombNotFound)?;

        if record.layer_count >= MAX_LAYERS {
            return Err(ContractError::MaxLayersReached);
        }

        let layer = LayerRecord {
            contributor: contributor.clone(),
            canvas_hash,
            created_at: env.ledger().timestamp(),
        };

        let layers_key = DataKey::BombLayers(bomb_id.clone());
        let mut layers: Vec<LayerRecord> = env
            .storage()
            .persistent()
            .get(&layers_key)
            .unwrap_or(Vec::new(&env));

        layers.push_back(layer);
        record.layer_count += 1;

        env.storage().persistent().set(&layers_key, &layers);
        env.storage().persistent().set(&bomb_key, &record);
        env.storage().persistent().extend_ttl(&bomb_key, 100, 518400);
        env.storage().persistent().extend_ttl(&layers_key, 100, 518400);

        env.events().publish(
            (symbol_short!("bomb"), symbol_short!("layer")),
            (contributor, bomb_id, record.layer_count),
        );

        Ok(record.layer_count)
    }

    /// Tip a bomb's creator. Caller sends XLM (native) to this contract,
    /// and we record the amount for the creator to withdraw later.
    pub fn tip(
        env: Env,
        tipper: Address,
        bomb_id: String,
        amount: i128,
    ) -> Result<(), ContractError> {
        tipper.require_auth();

        if amount <= 0 {
            return Err(ContractError::InvalidAmount);
        }

        let bomb_key = DataKey::Bomb(bomb_id.clone());
        let mut record: BombRecord = env
            .storage()
            .persistent()
            .get(&bomb_key)
            .ok_or(ContractError::BombNotFound)?;

        // Record tip for the creator (actual XLM transfer handled via frontend payment op)
        let tip_key = DataKey::TipBalance(record.creator.clone());
        let current: i128 = env.storage().persistent().get(&tip_key).unwrap_or(0);
        let new_balance = current.checked_add(amount).expect("overflow");
        env.storage().persistent().set(&tip_key, &new_balance);
        env.storage().persistent().extend_ttl(&tip_key, 100, 518400);

        record.tip_total = record.tip_total.checked_add(amount).expect("overflow");
        env.storage().persistent().set(&bomb_key, &record);
        env.storage().persistent().extend_ttl(&bomb_key, 100, 518400);

        env.events().publish(
            (symbol_short!("bomb"), symbol_short!("tip")),
            (tipper, bomb_id, amount),
        );

        Ok(())
    }

    // ---------- Folded canvas: commit / reveal ----------

    /// Start a folded canvas. The creator declares how many panels the figure
    /// has (e.g. 3 = head/torso/legs) and an optional reveal time-lock.
    /// `reveal_at` of 0 means it unfolds the moment the last panel is sealed.
    pub fn start_fold(
        env: Env,
        creator: Address,
        bomb_id: String,
        panel_count: u32,
        reveal_at: u64,
    ) -> Result<(), ContractError> {
        creator.require_auth();

        if panel_count == 0 || panel_count > MAX_PANELS {
            return Err(ContractError::InvalidAmount);
        }

        let key = DataKey::Fold(bomb_id.clone());
        if env.storage().persistent().has(&key) {
            return Err(ContractError::FoldAlreadyExists);
        }

        let record = FoldRecord {
            creator: creator.clone(),
            panel_count,
            committed_count: 0,
            revealed_count: 0,
            reveal_at,
            created_at: env.ledger().timestamp(),
        };

        env.storage().persistent().set(&key, &record);
        env.storage().persistent().extend_ttl(&key, 100, 518400);

        env.events().publish(
            (symbol_short!("fold"), symbol_short!("start")),
            (creator, bomb_id, panel_count),
        );

        Ok(())
    }

    /// Seal the next panel blind. `commitment` = sha256(content_hash || salt)
    /// hides the body; `seam_hash` commits to the public connector strip the
    /// next artist will draw from. Panels are sealed in order — the returned
    /// value is the index that was just sealed.
    pub fn commit_panel(
        env: Env,
        contributor: Address,
        bomb_id: String,
        commitment: BytesN<32>,
        seam_hash: BytesN<32>,
    ) -> Result<u32, ContractError> {
        contributor.require_auth();

        let fold_key = DataKey::Fold(bomb_id.clone());
        let mut fold: FoldRecord = env
            .storage()
            .persistent()
            .get(&fold_key)
            .ok_or(ContractError::FoldNotFound)?;

        if fold.committed_count >= fold.panel_count {
            return Err(ContractError::FoldFull);
        }

        let index = fold.committed_count; // sequential fold enforces order
        let panel = Panel {
            index,
            contributor: contributor.clone(),
            commitment,
            seam_hash,
            committed_at: env.ledger().timestamp(),
            revealed: false,
            content_hash: BytesN::from_array(&env, &[0u8; 32]),
        };

        let panel_key = DataKey::FoldPanel(bomb_id.clone(), index);
        env.storage().persistent().set(&panel_key, &panel);
        env.storage().persistent().extend_ttl(&panel_key, 100, 518400);

        fold.committed_count += 1;
        env.storage().persistent().set(&fold_key, &fold);
        env.storage().persistent().extend_ttl(&fold_key, 100, 518400);

        env.events().publish(
            (symbol_short!("fold"), symbol_short!("commit")),
            (contributor, bomb_id, index),
        );

        Ok(index)
    }

    /// Unfold a panel: prove the sealed body by revealing `content_hash` and
    /// the `salt`. The contract recomputes sha256(content_hash || salt) and
    /// checks it against the stored commitment. Only allowed once every panel
    /// is sealed (the fold is shut) and the time-lock has elapsed.
    pub fn reveal_panel(
        env: Env,
        contributor: Address,
        bomb_id: String,
        index: u32,
        content_hash: BytesN<32>,
        salt: BytesN<32>,
    ) -> Result<(), ContractError> {
        contributor.require_auth();

        let fold_key = DataKey::Fold(bomb_id.clone());
        let mut fold: FoldRecord = env
            .storage()
            .persistent()
            .get(&fold_key)
            .ok_or(ContractError::FoldNotFound)?;

        // The fold must be shut before anything unfolds.
        if fold.committed_count < fold.panel_count {
            return Err(ContractError::FoldNotShut);
        }

        // Honour the time-lock (the "won't unfold until a birthday" rule).
        if fold.reveal_at != 0 && env.ledger().timestamp() < fold.reveal_at {
            return Err(ContractError::RevealTooEarly);
        }

        let panel_key = DataKey::FoldPanel(bomb_id.clone(), index);
        let mut panel: Panel = env
            .storage()
            .persistent()
            .get(&panel_key)
            .ok_or(ContractError::PanelNotFound)?;

        if panel.revealed {
            return Err(ContractError::PanelAlreadyRevealed);
        }

        // Recompute the commitment from the revealed preimage.
        let mut preimage = Bytes::new(&env);
        preimage.append(&Bytes::from_slice(&env, &content_hash.to_array()));
        preimage.append(&Bytes::from_slice(&env, &salt.to_array()));
        let computed = env.crypto().sha256(&preimage).to_bytes();

        if computed != panel.commitment {
            return Err(ContractError::InvalidReveal);
        }

        panel.revealed = true;
        panel.content_hash = content_hash;
        env.storage().persistent().set(&panel_key, &panel);
        env.storage().persistent().extend_ttl(&panel_key, 100, 518400);

        fold.revealed_count += 1;
        env.storage().persistent().set(&fold_key, &fold);
        env.storage().persistent().extend_ttl(&fold_key, 100, 518400);

        env.events().publish(
            (symbol_short!("fold"), symbol_short!("reveal")),
            (contributor, bomb_id, index),
        );

        Ok(())
    }

    // ---------- Read functions ----------

    /// Get bomb record by UUID.
    pub fn get_bomb(env: Env, bomb_id: String) -> Result<BombRecord, ContractError> {
        let key = DataKey::Bomb(bomb_id);
        env.storage()
            .persistent()
            .get(&key)
            .ok_or(ContractError::BombNotFound)
    }

    /// Get all layers for a bomb.
    pub fn get_layers(env: Env, bomb_id: String) -> Result<Vec<LayerRecord>, ContractError> {
        let key = DataKey::BombLayers(bomb_id);
        env.storage()
            .persistent()
            .get(&key)
            .ok_or(ContractError::BombNotFound)
    }

    /// Get total tip balance for an address.
    pub fn get_tips(env: Env, address: Address) -> i128 {
        let key = DataKey::TipBalance(address);
        env.storage().persistent().get(&key).unwrap_or(0)
    }

    /// Get total bombs registered.
    pub fn get_bomb_count(env: Env) -> u32 {
        env.storage().instance().get(&DataKey::BombCount).unwrap_or(0)
    }

    /// Get a folded canvas record by UUID.
    pub fn get_fold(env: Env, bomb_id: String) -> Result<FoldRecord, ContractError> {
        env.storage()
            .persistent()
            .get(&DataKey::Fold(bomb_id))
            .ok_or(ContractError::FoldNotFound)
    }

    /// Get a single sealed panel by index.
    pub fn get_panel(env: Env, bomb_id: String, index: u32) -> Result<Panel, ContractError> {
        env.storage()
            .persistent()
            .get(&DataKey::FoldPanel(bomb_id, index))
            .ok_or(ContractError::PanelNotFound)
    }
}

// ---------- Tests ----------

#[cfg(test)]
mod test {
    use super::*;
    use soroban_sdk::testutils::{Address as _, Ledger as _};
    use soroban_sdk::Env;

    #[test]
    fn test_initialize() {
        let env = Env::default();
        let contract_id = env.register(LovebombContract, ());
        let client = LovebombContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        client.initialize(&admin);

        assert_eq!(client.get_bomb_count(), 0);
    }

    #[test]
    fn test_register_bomb() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(LovebombContract, ());
        let client = LovebombContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let creator = Address::generate(&env);

        client.initialize(&admin);

        let bomb_id = String::from_str(&env, "test-bomb-uuid");
        let hash = BytesN::from_array(&env, &[0u8; 32]);

        client.register_bomb(&creator, &bomb_id, &hash);

        assert_eq!(client.get_bomb_count(), 1);

        let record = client.get_bomb(&bomb_id);
        assert_eq!(record.creator, creator);
        assert_eq!(record.layer_count, 0);
    }

    #[test]
    fn test_add_layer() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(LovebombContract, ());
        let client = LovebombContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let creator = Address::generate(&env);
        let contributor = Address::generate(&env);

        client.initialize(&admin);

        let bomb_id = String::from_str(&env, "test-bomb-uuid");
        let hash = BytesN::from_array(&env, &[0u8; 32]);
        let layer_hash = BytesN::from_array(&env, &[1u8; 32]);

        client.register_bomb(&creator, &bomb_id, &hash);

        let count = client.add_layer(&contributor, &bomb_id, &layer_hash);
        assert_eq!(count, 1);

        let layers = client.get_layers(&bomb_id);
        assert_eq!(layers.len(), 1);
        assert_eq!(layers.get(0).unwrap().contributor, contributor);
    }

    // Compute commitment exactly as the contract does: sha256(content || salt).
    fn commitment_of(env: &Env, content: &BytesN<32>, salt: &BytesN<32>) -> BytesN<32> {
        let mut preimage = Bytes::new(env);
        preimage.append(&Bytes::from_slice(env, &content.to_array()));
        preimage.append(&Bytes::from_slice(env, &salt.to_array()));
        env.crypto().sha256(&preimage).to_bytes()
    }

    #[test]
    fn test_fold_commit_reveal_roundtrip() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(LovebombContract, ());
        let client = LovebombContractClient::new(&env, &contract_id);

        let creator = Address::generate(&env);
        let artist_b = Address::generate(&env);
        let bomb_id = String::from_str(&env, "fold-1");

        // 2-panel fold, no time-lock.
        client.start_fold(&creator, &bomb_id, &2, &0);

        let content_a = BytesN::from_array(&env, &[7u8; 32]);
        let salt_a = BytesN::from_array(&env, &[3u8; 32]);
        let seam_a = BytesN::from_array(&env, &[9u8; 32]);
        let commit_a = commitment_of(&env, &content_a, &salt_a);

        let idx = client.commit_panel(&creator, &bomb_id, &commit_a, &seam_a);
        assert_eq!(idx, 0);

        // Body stays hidden: only the commitment + public seam are on-chain.
        let panel0 = client.get_panel(&bomb_id, &0);
        assert!(!panel0.revealed);
        assert_eq!(panel0.seam_hash, seam_a);
        assert_eq!(panel0.content_hash, BytesN::from_array(&env, &[0u8; 32]));

        // Second panel seals the fold shut.
        let content_b = BytesN::from_array(&env, &[5u8; 32]);
        let salt_b = BytesN::from_array(&env, &[1u8; 32]);
        let seam_b = BytesN::from_array(&env, &[0u8; 32]);
        let commit_b = commitment_of(&env, &content_b, &salt_b);
        client.commit_panel(&artist_b, &bomb_id, &commit_b, &seam_b);

        let fold = client.get_fold(&bomb_id);
        assert_eq!(fold.committed_count, 2);

        // Unfold both panels with valid preimages.
        client.reveal_panel(&creator, &bomb_id, &0, &content_a, &salt_a);
        client.reveal_panel(&artist_b, &bomb_id, &1, &content_b, &salt_b);

        let revealed = client.get_panel(&bomb_id, &0);
        assert!(revealed.revealed);
        assert_eq!(revealed.content_hash, content_a);
        assert_eq!(client.get_fold(&bomb_id).revealed_count, 2);
    }

    #[test]
    fn test_reveal_before_fold_shut_rejected() {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register(LovebombContract, ());
        let client = LovebombContractClient::new(&env, &contract_id);

        let creator = Address::generate(&env);
        let bomb_id = String::from_str(&env, "fold-early");
        client.start_fold(&creator, &bomb_id, &2, &0);

        let content = BytesN::from_array(&env, &[7u8; 32]);
        let salt = BytesN::from_array(&env, &[3u8; 32]);
        let seam = BytesN::from_array(&env, &[9u8; 32]);
        client.commit_panel(&creator, &bomb_id, &commitment_of(&env, &content, &salt), &seam);

        // Only 1 of 2 sealed — fold is not shut, reveal must fail.
        let res = client.try_reveal_panel(&creator, &bomb_id, &0, &content, &salt);
        assert_eq!(res, Err(Ok(ContractError::FoldNotShut)));
    }

    #[test]
    fn test_time_lock_enforced() {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register(LovebombContract, ());
        let client = LovebombContractClient::new(&env, &contract_id);

        let creator = Address::generate(&env);
        let bomb_id = String::from_str(&env, "fold-locked");
        // Reveal locked until timestamp 1_000_000 (a birthday).
        client.start_fold(&creator, &bomb_id, &1, &1_000_000);

        let content = BytesN::from_array(&env, &[2u8; 32]);
        let salt = BytesN::from_array(&env, &[4u8; 32]);
        let seam = BytesN::from_array(&env, &[0u8; 32]);
        client.commit_panel(&creator, &bomb_id, &commitment_of(&env, &content, &salt), &seam);

        // Before the lock elapses: rejected.
        let res = client.try_reveal_panel(&creator, &bomb_id, &0, &content, &salt);
        assert_eq!(res, Err(Ok(ContractError::RevealTooEarly)));

        // Warp past the lock: succeeds.
        env.ledger().set_timestamp(1_000_001);
        client.reveal_panel(&creator, &bomb_id, &0, &content, &salt);
        assert!(client.get_panel(&bomb_id, &0).revealed);
    }

    #[test]
    fn test_bad_reveal_rejected() {
        let env = Env::default();
        env.mock_all_auths();
        let contract_id = env.register(LovebombContract, ());
        let client = LovebombContractClient::new(&env, &contract_id);

        let creator = Address::generate(&env);
        let bomb_id = String::from_str(&env, "fold-cheat");
        client.start_fold(&creator, &bomb_id, &1, &0);

        let content = BytesN::from_array(&env, &[2u8; 32]);
        let salt = BytesN::from_array(&env, &[4u8; 32]);
        let seam = BytesN::from_array(&env, &[0u8; 32]);
        client.commit_panel(&creator, &bomb_id, &commitment_of(&env, &content, &salt), &seam);

        // Try to reveal a different body than was sealed — binding must hold.
        let forged = BytesN::from_array(&env, &[99u8; 32]);
        let res = client.try_reveal_panel(&creator, &bomb_id, &0, &forged, &salt);
        assert_eq!(res, Err(Ok(ContractError::InvalidReveal)));
    }

    #[test]
    fn test_duplicate_bomb_rejected() {
        let env = Env::default();
        env.mock_all_auths();

        let contract_id = env.register(LovebombContract, ());
        let client = LovebombContractClient::new(&env, &contract_id);

        let admin = Address::generate(&env);
        let creator = Address::generate(&env);

        client.initialize(&admin);

        let bomb_id = String::from_str(&env, "dup-test");
        let hash = BytesN::from_array(&env, &[0u8; 32]);

        client.register_bomb(&creator, &bomb_id, &hash);

        // Second registration should fail
        let result = client.try_register_bomb(&creator, &bomb_id, &hash);
        assert!(result.is_err());
    }
}
