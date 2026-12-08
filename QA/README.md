# 验证材料

- P0-control、P1-blade、P2-parry、P3-meadow 为开发里程碑。P0 的锥形控制器仅出现在第一阶段验证图中。
- V01-title-world、V01-perfect-parry、V01-spin-cut、V01-elite 为实际 WebGL 画布图片。截图保留游戏场景层，标题文字与 HUD 在独立的 DOM 层绘制。
- P4-challenge 和 P4-death-retry 记录正常挑战、结算和重开；P6-mechanics 记录独立单项断言；P6-benchmark 是一分钟性能样本；P6-recording 记录带原声实机视频的采集条件。
- 后缀为 JSON 的文件为直接测得的数据。JPEG 为实际采样画面的压缩副本。复验时开发服务会在本目录产生新的 PNG 和 JSON。


V021-sheath-and-spin.jpg 的左列取自 V0.2.0，右列取自 V0.2.1。两版从同一地点、同一镜头输入三刀，首行处于归鞘姿势，第二行取旋身攻击中段。V021-motion-before.json 和 V021-motion-after.json 保存了对应实机的逐帧腕部、刀尖、髋和披风运动。V02-combat、V02-systems、V02-journey 和 V02-performance 记录当前构建的机制、场景、全程与性能。
