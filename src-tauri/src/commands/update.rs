use crate::fsutil::assert_under_any_root;
use crate::scanner::sources::find_root_for_path;
use crate::scanner::{SkillUpdateResult, SkillUpdateStatus};
use std::path::{Path, PathBuf};
use std::process::Command;

#[tauri::command]
pub fn get_skill_update_status(path: String) -> Result<SkillUpdateStatus, String> {
    let skill_path = PathBuf::from(&path);
    status_for_path(&skill_path)
}

#[tauri::command]
pub fn update_skill_from_remote(path: String) -> Result<SkillUpdateResult, String> {
    let skill_path = PathBuf::from(&path);
    let status = status_for_path(&skill_path)?;
    if !status.can_update {
        return Err(status
            .reason
            .unwrap_or_else(|| "skill cannot be updated".into()));
    }

    let repo = PathBuf::from(
        status
            .repo_path
            .clone()
            .ok_or_else(|| "Git repository not found".to_string())?,
    );

    let fetch = run_git(&repo, &["fetch", "--prune"])?;
    let pull = run_git(&repo, &["pull", "--ff-only"])?;
    let output = [fetch, pull]
        .into_iter()
        .filter(|s| !s.trim().is_empty())
        .collect::<Vec<_>>()
        .join("\n");

    Ok(SkillUpdateResult {
        repo_path: repo.display().to_string(),
        branch: current_branch(&repo).ok().filter(|s| !s.is_empty()),
        output,
    })
}

fn status_for_path(path: &Path) -> Result<SkillUpdateStatus, String> {
    assert_under_any_root(path).map_err(|e| e.to_string())?;

    let Some(root) = find_root_for_path(path) else {
        return Ok(not_updatable(path, "路径不在已知扫描根内"));
    };
    if !root.writable {
        return Ok(not_updatable(path, "只读来源不可更新"));
    }

    let start = if path.is_file() {
        path.parent().unwrap_or(path)
    } else {
        path
    };
    let root_path = root.path.canonicalize().unwrap_or(root.path);
    let Some(repo) = find_git_repo(start, &root_path) else {
        return Ok(not_updatable(path, "未发现 Git 仓库"));
    };

    let branch = current_branch(&repo).ok().filter(|s| !s.is_empty());
    let has_remote = has_remote(&repo).unwrap_or(false);
    let dirty = is_dirty(&repo).unwrap_or(true);

    let reason = if !has_remote {
        Some("无 remote".to_string())
    } else if dirty {
        Some("有本地未提交改动".to_string())
    } else if branch.is_none() {
        Some("当前不在分支上".to_string())
    } else {
        None
    };

    Ok(SkillUpdateStatus {
        path: path.display().to_string(),
        repo_path: Some(repo.display().to_string()),
        branch,
        has_remote,
        dirty,
        can_update: reason.is_none(),
        reason,
    })
}

fn not_updatable(path: &Path, reason: &str) -> SkillUpdateStatus {
    SkillUpdateStatus {
        path: path.display().to_string(),
        repo_path: None,
        branch: None,
        has_remote: false,
        dirty: false,
        can_update: false,
        reason: Some(reason.into()),
    }
}

fn find_git_repo(start: &Path, root: &Path) -> Option<PathBuf> {
    let mut current = start.canonicalize().unwrap_or_else(|_| start.to_path_buf());
    loop {
        if current.join(".git").exists() {
            return Some(current);
        }
        if current == root || !current.starts_with(root) {
            return None;
        }
        if !current.pop() {
            return None;
        }
    }
}

fn current_branch(repo: &Path) -> Result<String, String> {
    run_git(repo, &["branch", "--show-current"]).map(|s| s.trim().to_string())
}

fn has_remote(repo: &Path) -> Result<bool, String> {
    Ok(!run_git(repo, &["remote"])?.trim().is_empty())
}

fn is_dirty(repo: &Path) -> Result<bool, String> {
    Ok(!run_git(repo, &["status", "--porcelain"])?.trim().is_empty())
}

fn run_git(repo: &Path, args: &[&str]) -> Result<String, String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(repo)
        .output()
        .map_err(|e| format!("failed to run git: {}", e))?;

    let stdout = String::from_utf8_lossy(&output.stdout).to_string();
    let stderr = String::from_utf8_lossy(&output.stderr).to_string();
    if output.status.success() {
        Ok([stdout, stderr]
            .into_iter()
            .filter(|s| !s.trim().is_empty())
            .collect::<Vec<_>>()
            .join("\n"))
    } else {
        Err(if stderr.trim().is_empty() {
            stdout
        } else {
            stderr
        })
    }
}
