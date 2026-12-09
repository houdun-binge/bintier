//! 崩溃重启退避。
//!
//! 纯函数，不碰进程/时钟，方便单测。策略：1s → 2s → 4s → 8s → 16s，
//! 第 5 次仍失败就置 `faulted(E2003)`，不再无限重启刷日志。

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Action {
    Restart,
    GiveUp,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct RestartDecision {
    pub action: Action,
    pub delay_ms: u64,
}

#[derive(Debug, Clone, Copy)]
pub struct BackoffPolicy {
    pub base_ms: u64,
    pub factor: u64,
    pub max_attempts: u32,
    pub max_ms: u64,
}

impl Default for BackoffPolicy {
    fn default() -> Self {
        Self {
            base_ms: 1_000,
            factor: 2,
            max_attempts: 5,
            max_ms: 32_000,
        }
    }
}

impl BackoffPolicy {
    /// 第 `attempt` 次重启（从 0 计）前的等待时间。
    pub fn delay_ms(&self, attempt: u32) -> u64 {
        let mut delay = self.base_ms;
        let mut i = 0u32;
        while i < attempt {
            // 提前收敛，避免 attempt 极大时变成死循环。
            if delay >= self.max_ms {
                return self.max_ms;
            }
            delay = delay
                .saturating_mul(self.factor.max(1))
                .min(self.max_ms);
            i += 1;
        }
        delay.min(self.max_ms)
    }

    /// 连续崩溃 `attempts` 次后的决策。
    pub fn decide(&self, attempts: u32) -> RestartDecision {
        if attempts >= self.max_attempts {
            RestartDecision {
                action: Action::GiveUp,
                delay_ms: 0,
            }
        } else {
            RestartDecision {
                action: Action::Restart,
                delay_ms: self.delay_ms(attempts),
            }
        }
    }

    /// 进程稳定运行超过该时长后，重启计数归零。
    pub fn stability_window_ms(&self) -> u64 {
        // 稳定 60s 视为「这次崩溃与上次无关」
        60_000
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn exponential_delays() {
        let p = BackoffPolicy::default();
        assert_eq!(p.delay_ms(0), 1_000);
        assert_eq!(p.delay_ms(1), 2_000);
        assert_eq!(p.delay_ms(2), 4_000);
        assert_eq!(p.delay_ms(3), 8_000);
        assert_eq!(p.delay_ms(4), 16_000);
    }

    #[test]
    fn delay_is_capped() {
        let p = BackoffPolicy {
            max_ms: 5_000,
            ..Default::default()
        };
        assert_eq!(p.delay_ms(3), 5_000);
        assert_eq!(p.delay_ms(99), 5_000);
    }

    #[test]
    fn gives_up_after_max_attempts() {
        let p = BackoffPolicy::default();
        assert_eq!(p.decide(4).action, Action::Restart);
        assert_eq!(p.decide(5).action, Action::GiveUp);
        assert_eq!(p.decide(5).delay_ms, 0);
    }

    #[test]
    fn no_overflow_on_large_attempt() {
        let p = BackoffPolicy::default();
        assert!(p.delay_ms(u32::MAX) <= p.max_ms);
    }
}
