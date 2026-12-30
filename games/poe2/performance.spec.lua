describe("PoE2 browser performance ports", function()
	it("clears the previous build's calculation data before load and Compare", function()
		newBuild()
		build.skillsTab:PasteSocketGroup("Spark 20/0  1")
		runCallback("OnFrame")
		local xml = build:SaveDB("cache test")
		local function checkLoad(load)
			for _, mode in ipairs({ "MAIN", "CALCS", "CALCULATOR" }) do
				GlobalCache.cachedData[mode].stale = true
			end
			load()
			for _, mode in ipairs({ "MAIN", "CALCS", "CALCULATOR" }) do
				assert.is_nil(GlobalCache.cachedData[mode].stale, mode)
			end
		end
		checkLoad(function() loadBuildFromXML(xml) end)
		checkLoad(function() assert.is_true(build.compareTab:ImportBuild(xml, "Copy")) end)
	end)

	it("reuses passive results and preserves cross-set Full DPS on paths and removals", function()
		newBuild()
		build.skillsTab:PasteSocketGroup("Spark 20/0  1")
		build.skillsTab:PasteSocketGroup("Elemental Weakness 20/0  1")
		local spark, curse = build.skillsTab.socketGroupList[1], build.skillsTab.socketGroupList[2]
		spark.set1, spark.set2, spark.set3 = true, false, false
		curse.set1, curse.set2, curse.set3 = false, true, false
		spark.includeInFullDPS = true
		build.mainSocketGroup = 1
		build.buildFlag = true
		runCallback("OnFrame")
		local tab = build.calcsTab
		assert.is_table(tab.mainEnv.weaponSetEnvs[2])
		tab.powerStat = { stat = "FullDPS" }
		local calculate, base = tab:GetMiscCalculator()
		assert.is_true(base.FullDPS > 0)
		local fast = tab:CreateNodePowerCalculator(calculate)
		local effect = build.spec.nodes[37991] -- Curse Effect
		local speed = build.spec.nodes[4536] -- Quarterstaff Speed
		local unused = { addNodes = { [speed] = true } }
		local first = fast(unused)
		assert.are.equal(base.FullDPS, first.FullDPS)
		-- Reuse the recorded result, including its original per-skill rows.
		assert.is_true(rawequal(first.SkillDPS, fast(unused).SkillDPS))
		for _, override in ipairs({
			{ addNodes = { [effect] = true } },
			{ addNodes = { [speed] = true, [effect] = true } },
		}) do
			local expected = calculate(override, true, { fullDPSOnly = true })
			local actual = fast(override)
			assert.are.equal(expected.FullDPS, actual.FullDPS)
			assert.are.equal(expected.FullDotDPS, actual.FullDotDPS)
			assert.same(expected.SkillDPS, actual.SkillDPS)
		end

		effect.alloc = true
		effect.allocMode = 2
		build.spec.allocNodes[effect.id] = effect
		build.buildFlag = true
		runCallback("OnFrame")
		local updated, updatedBase = tab:GetMiscCalculator()
		local remove = { removeNodes = { [effect] = true } }
		local expected = updated(remove, true, { fullDPSOnly = true })
		assert.is_true(updatedBase.FullDPS > expected.FullDPS)
		assert.are.equal(expected.FullDPS, tab:CreateNodePowerCalculator(updated)(remove).FullDPS)
	end)

	it("reuses unique slot scores while reevaluating visible slots and effective weapon sets", function()
		local charm = { name = "Charm", base = { charm = true }, raw = "charm" }
		local item = { name = "Ring", base = { }, raw = "ring" }
		local showRing = true
		local calls = { }
		local function calculate(override)
			local slot = override.repSlotName or "Charm"
			calls[slot] = (calls[slot] or 0) + 1
			assert.is_nil(override.toggleFlask)
			if slot == "Charm" then
				assert.are.equal(charm, override.toggleCharm)
			end
			return { CombinedDPS = slot == "Ring 3" and 100 or 0, TotalDPS = -20 }
		end
		local build = {
			outputRevision = 1,
			calcsTab = { mainEnv = { weaponSet = 1 }, GetMiscCalculator = function() return calculate end },
		}
		local itemsTab = {
			build = build,
			activeItemSet = { weaponSet = 1 },
			slots = {
				["Ring 1"] = { shown = function() return true end },
				["Ring 3"] = { shown = function() return showRing end },
				["Charm"] = { shown = function() return true end },
				["Weapon 1 Swap"] = { weaponSet = 2, shown = function() return false end },
				["Weapon 1 Set 3"] = { weaponSet = 3, shown = function() return false end },
			},
			IsItemValidForSlot = function(_, candidate, slotName)
				return (candidate == charm) == (slotName == "Charm")
			end,
		}
		local control = new("ItemDBControl"):ItemDBControl(nil, { 0, 0, 100, 100 }, itemsTab, { list = { charm, item } }, "UNIQUE")
		control.DoesItemMatchFilters = function() return true end
		control.sortDetail = { stat = "CombinedDPS" }
		control.sortOrder = { control.sortControl.STAT, control.sortControl.NAME }

		control:ListBuilder()
		control:ListBuilder()
		assert.same({ ["Ring 1"] = 1, ["Ring 3"] = 1, Charm = 1 }, calls)
		assert.are.equal(100, item.measuredPower)
		assert.are.equal(0, charm.measuredPower)

		showRing = false
		control:ListBuilder()
		assert.are.equal(0, item.measuredPower)
		assert.are.equal(1, calls["Ring 3"])

		build.calcsTab.mainEnv.weaponSet = 2
		control:ListBuilder()
		assert.are.equal(1, calls["Weapon 1 Swap"])
		build.outputRevision = 2
		control:ListBuilder()
		assert.are.equal(2, calls["Weapon 1 Swap"])

		item.raw = "replaced ring"
		control:ListBuilder()
		assert.are.equal(3, calls["Weapon 1 Swap"])

		control.sortDetail = { stat = "TotalDPS" }
		control:ListBuilder()
		assert.are.equal(-20, item.measuredPower)
		assert.are.equal(4, calls["Weapon 1 Swap"])
		build.calcsTab.mainEnv = nil
		itemsTab.activeItemSet.weaponSet = 3
		control:ListBuilder()
		assert.are.equal(1, calls["Weapon 1 Set 3"])
	end)

	it("clears old cluster scores without evaluating them for Offence/Defence", function()
		local tabClass = common.classes.CalcsTab
		local visible = { id = 101, modKey = "visible", power = { singleStat = 99 } }
		local granted = { id = 102, modKey = "granted", power = { singleStat = 99 } }
		local tab = setmetatable({
			build = { spec = { nodes = { }, tree = { clusterNodeMap = { visible, granted } } } },
			mainEnv = { grantedPassives = { [granted.id] = true }, radiusJewelList = { } },
		}, { __index = tabClass })
		local calls = { }
		function tab:GetMiscCalculator()
			return function(override, useFullDPS, options, skipEHP)
				table.insert(calls, { node = next(override.addNodes), useFullDPS = useFullDPS, options = options, skipEHP = skipEHP })
				return {
					TotalDPS = 10, FullDPS = 25, CombinedDPS = 10,
					LifeUnreserved = 100, Armour = 0, EnergyShield = 0, Evasion = 0,
					LifeRegenRecovery = 0, EnergyShieldRegenRecovery = 0,
				}
			end, {
				TotalDPS = 2, FullDPS = 5, CombinedDPS = 2,
				LifeUnreserved = 100, Life = 100, Armour = 0, EnergyShield = 0, Evasion = 0,
				LifeRegenRecovery = 0, EnergyShieldRegenRecovery = 0,
			}
		end
		local function run()
			local builder = coroutine.create(tab.PowerBuilder)
			repeat
				local ok, err = coroutine.resume(builder, tab)
				assert(ok, err)
			until coroutine.status(builder) == "dead"
		end
		run()
		assert.are.equal(0, #calls)
		assert.same({ }, visible.power)
		assert.same({ }, granted.power)

		tab.powerStat = { stat = "TotalDPS" }
		run()
		assert.are.equal(1, #calls)
		assert.are.equal(visible, calls[1].node)
		assert.is_true(calls[1].skipEHP)
		assert.are.equal(8, visible.power.singleStat)
		assert.same({ }, granted.power)

		tab.powerStat = { stat = "FullDPS" }
		run()
		assert.are.equal(2, #calls)
		assert.is_true(calls[2].useFullDPS)
		assert.same({ fullDPSOnly = true, reusePassives = true, prepareMeleeHits = true }, calls[2].options)
		assert.are.equal(20, visible.power.singleStat)

		local normal = { id = 103, type = "Normal", modKey = "normal", power = { } }
		tab.build.spec.nodes[normal.id] = normal
		-- Unreachable ascendancy passives must be skipped in both serial and helper passes.
		local unreachable = { id = 104, type = "Normal", ascendancyName = "Witch1", modKey = "hidden", power = { } }
		tab.build.spec.nodes[unreachable.id] = unreachable
		tab.powerStat = nil
		run()
		assert.are.equal(3, #calls)
		assert.is_nil(unreachable.power.singleStat)
		assert.are.equal(normal, calls[3].node)
		assert.is_false(calls[3].useFullDPS)
		assert.is_true(calls[3].skipEHP)

		local serialPower = normal.power.singleStat
		local delegated = false
		tab.powerMax = nil
		tab.nodePowerBatchAvailable = function() return true end
		tab.evaluateNodePowerBatch = function(self, items, calc, base)
			-- A frame can draw the tree while the helper job is outstanding.
			assert.is_table(self.powerMax)
			assert.are.equal(serialPower, normal.power.singleStat)
			assert.are.equal(1, #items)
			delegated = true
			coroutine.yield()
			return { self:EvaluateNodePowerItem(items[1], calc, base) }
		end
		run()
		assert.is_true(delegated)
		assert.are.equal(serialPower, normal.power.singleStat)
		assert.same({ }, visible.power)
	end)

	it("merges delegated path scores and falls back to the same calculator if helpers fail", function()
		local node = { power = { pathPowerPending = true } }
		local override = { addNodes = { [node] = true } }
		local tab = setmetatable({
			powerStat = { stat = "TotalDPS" },
			build = { },
		}, { __index = common.classes.CalcsTab })
		local localCalls = 0
		local function calculate(args)
			assert.are.equal(override, args)
			localCalls = localCalls + 1
			return { TotalDPS = 38 }
		end
		tab.nodePowerBatchAvailable = function() return true end
		for _, useHelper in ipairs({ true, false }) do
			tab.pathPowerQueue = {
				list = { { node = node, override = override } },
				calcFunc = calculate,
				calcBase = { TotalDPS = 30 },
			}
			tab.evaluateNodePowerBatch = function(_, items, _, _, pathPower)
				assert.is_true(pathPower)
				assert.same({ override }, items)
				if useHelper then return { { singleStat = 8 } } end
			end
			tab:PathPowerBuilder()
			assert.are.equal(8, node.power.pathPower)
			assert.is_nil(node.power.pathPowerPending)
			assert.is_nil(tab.pathPowerQueue)
		end
		assert.are.equal(1, localCalls)
	end)

	it("does not retain a calculation environment through queued path overrides", function()
		newBuild()
		local calculate = build.calcsTab:GetMiscCalculator()
		local override = { addNodes = { } }
		local first = calculate(override, false, nil, true)
		-- extraJewelFuncs.actor links the caller's override back to the whole environment.
		assert.is_nil(override.extraJewelFuncs)
		assert.is_number(first.Life)
		assert.are.equal(first.Life, calculate(override, false, nil, true).Life)
		assert.is_nil(override.extraJewelFuncs)
	end)

	it("preserves every selectable power metric when unused calculation stages are skipped", function()
		newBuild()
		build.skillsTab:PasteSocketGroup("Fireball 10/0  1")
		runCallback("OnFrame")
		build.skillsTab:PasteSocketGroup("Skeletal Sniper 20/0  1")
		runCallback("OnFrame")
		build.skillsTab.socketGroupList[1].includeInFullDPS = true
		build.skillsTab.socketGroupList[2].includeInFullDPS = true
		build.viewMode = "TREE"
		for group = 1, 2 do
			build.mainSocketGroup = group
			build.buildFlag = true
			runCallback("OnFrame")
			local calculate, base = build.calcsTab:GetMiscCalculator()
			local override = { conditions = { } }
			local full = calculate(override, true)
			local skipped = calculate(override, false, nil, true)
			local defence = calculate(override, false)
			local fullDPS = calculate(override, true, { fullDPSOnly = true })
			assert.is_number(full.FullDPS)
			assert.is_number(full.TotalEHP)
			assert.is_nil(skipped.FullDPS)
			assert.is_nil(skipped.TotalEHP)
			assert.is_nil(defence.FullDPS)
			assert.is_nil(fullDPS.TotalEHP)
			assert.are.equal(group == 2, full.Minion ~= nil)
			assert.is_number(defence.PhysicalMaximumHitTaken)
			assert.is_nil(skipped.PhysicalMaximumHitTaken)

			for _, metric in ipairs(data.powerStatList) do
				if metric.stat and not metric.ignoreForNodes then
					local output = metric.stat == "FullDPS" and fullDPS or metric.requiresEHP and defence or skipped
					assert.are.equal(data.powerStatList.GetFromOutput(full, metric),
						data.powerStatList.GetFromOutput(output, metric), metric.stat)
				end
			end
			local offenceFull, defenceFull = build.calcsTab:CalculateCombinedOffDefStat(full, base)
			local offenceSkip, defenceSkip = build.calcsTab:CalculateCombinedOffDefStat(skipped, base)
			assert.are.equal(offenceFull, offenceSkip)
			assert.are.equal(defenceFull, defenceSkip)
		end
	end)

	it("culls complete offscreen assets while retaining a visible half of split artwork", function()
		local view = new("PassiveTreeView"):PassiveTreeView()
		view.assetScreenWidth, view.assetScreenHeight = 100, 100
		local asset = { found = true, width = 5, height = 10, handle = { } }
		local originalDrawImage = _G.DrawImage
		local captured = { }
		_G.DrawImage = function(_, x, y) table.insert(captured, { x, y }) end
		view:DrawAsset(asset, -30, 30, 1)
		view:DrawAsset(asset, 5, -24, 1, true)
		view:DrawAsset(asset, 5, -12, 1)
		view:DrawAsset(asset, 5, -12, 1, true)
		view:DrawAsset(asset, 104, 10, 1)
		_G.DrawImage = originalDrawImage
		assert.same({ { 0, -22 }, { 0, -32 }, { 0, -12 }, { 99, 0 } }, captured)
	end)

	it("only calculates eligible replacements for a unique at its limit", function()
		newBuild()
		local ring = new("Item"):Item("Rarity: Unique\nExample Ring\nRuby Ring")
		ring.limit = 1
		local itemsTab = build.itemsTab
		local slots = itemsTab.slots
		itemsTab.slots = {
			["Ring 1"] = slots["Ring 1"],
			["Ring 2"] = slots["Ring 2"],
		}
		itemsTab.items[1] = ring
		itemsTab.slots["Ring 1"].selItemId = 1
		itemsTab.slots["Ring 2"].selItemId = 0
		itemsTab.showStatDifferences = true
		itemsTab.UpdateSockets = function() end
		local calls = { }
		local output = { FullDPS = 1, CombinedDPS = 1, TotalEHP = 1 }
		build.calcsTab.GetMiscCalculator = function()
			return function(override)
				table.insert(calls, override.repSlotName)
				return output
			end, output
		end
		build.AddStatComparesToTooltip = function() end
		itemsTab:AddItemTooltip(new("Tooltip"):Tooltip(), ring, nil, false)
		assert.same({ "Ring 1" }, calls)

		calls = { }
		ring.limit = 2
		itemsTab:AddItemTooltip(new("Tooltip"):Tooltip(), ring, nil, false)
		table.sort(calls)
		assert.same({ "Ring 1", "Ring 2", "Ring 2" }, calls)
	end)
end)
