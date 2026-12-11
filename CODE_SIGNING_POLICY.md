# Code signing policy

> 状态：已按 SignPath Foundation 要求建立本页，免费签名申请审核中。
> 批准前发布的安装包均为**未签名**版本，签名生效后会在 Release 说明里注明。

## Code signing policy

Free code signing provided by [SignPath.io](https://signpath.io), certificate by
[SignPath Foundation](https://signpath.org).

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
