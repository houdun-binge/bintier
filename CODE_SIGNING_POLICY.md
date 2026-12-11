# Code signing policy

> 状态：**尚未启用代码签名**，当前所有安装包均为未签名版本。
> 本页是按 SignPath Foundation 要求预先建立的策略声明，签名启用后生效。

## Code signing policy

启用后的签名来源：free code signing provided by [SignPath.io](https://signpath.io),
certificate by [SignPath Foundation](https://signpath.org).

Only binaries produced by the public GitHub Actions workflow in this repository are
signed. Every signing request is reviewed and approved manually by a project approver
before the signature is issued.

## Team roles

- Committers and reviewers: [@houdun-binge](https://github.com/houdun-binge)
- Approvers: [@houdun-binge](https://github.com/houdun-binge)

## Privacy policy

This program will not transfer any information to other networked systems unless
specifically requested by the user or the person installing or operating it.

The documented exceptions are listed in [PRIVACY.md](./PRIVACY.md): the on-demand
kernel version check and kernel download against GitHub Releases, the update check
of the installed build, and the EasyTier peer connections configured by the user.

## Third-party components

BinTier ships upstream open source components (EasyTier kernel, Wintun, WinDivert).
They are **not** signed with this certificate and are distributed under their own
licenses, see [THIRD-PARTY-NOTICES.md](./THIRD-PARTY-NOTICES.md).
