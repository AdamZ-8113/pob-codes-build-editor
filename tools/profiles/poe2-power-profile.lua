-- Appended to TreeTab in memory by profile-poe2-power.mjs only.
do
    local encode = require("dkjson").encode
    local state = {}
    local draw = TreeTabClass.Draw
    local installed

    local function number(value)
        return value == nil and "nil" or string.format("%.17g", value)
    end

    local function snapshot(tab)
        local rows = {}
        local function add(id, power)
            power = power or {}
            rows[#rows + 1] = table.concat({
                id, number(power.singleStat), number(power.offence), number(power.defence),
                number(power.pathPower), tostring(power.pathPowerPending)
            }, ":")
        end
        for id, node in pairs(tab.build.spec.nodes) do add("n" .. id, node.power) end
        for id, node in pairs(tab.build.spec.tree.clusterNodeMap) do add("c" .. id, node.power) end
        for key, value in pairs(tab.powerMax) do rows[#rows + 1] = "max:" .. key .. ":" .. number(value) end
        for _, row in ipairs(tab.build.treeTab:BuildPowerReportList(tab.powerStat)) do
            rows[#rows + 1] = table.concat({
                "row", row.id or row.name, number(row.power), number(row.pathPower),
                row.powerStr, row.pathPowerStr, tostring(row.allocated), number(row.pathDist)
            }, ":")
        end
        table.sort(rows)
        return table.concat(rows, "\n")
    end

    local function install(tab)
        local power, path = tab.PowerBuilder, tab.PathPowerBuilder
        function tab:PowerBuilder(...)
            state.begin = GetTime()
            power(self, ...)
            state.nodes = GetTime() - state.begin
            state.nodeStatus = copyTable(self.nodePowerStatus or {})
            state.paths = self.pathPowerQueue and #self.pathPowerQueue.list or 0
            if not self.pathPowerQueue then state.done = state.nodes end
        end
        function tab:PathPowerBuilder(...)
            path(self, ...)
            state.done = GetTime() - state.begin
            state.pathStatus = copyTable(self.nodePowerStatus or {})
        end

        -- The first reset requests a report. The second collects the full
        -- snapshot after the calculation clock has stopped.
        local profile = getRuntimeProfile
        getRuntimeProfile = function(reset)
            local result = profile(reset)
            if reset and not state.started then
                local metric
                for _, stat in ipairs(data.powerStatList) do
                    if stat.stat == "METRIC" and not stat.ignoreForNodes then metric = stat end
                end
                assert(metric, "Unknown PoB2 node power stat")
                tab.nodePowerMaxDepth = DEPTH
                tab.build.treeTab.controls.powerReportList.shown = true
                tab.build.treeTab:SetPowerCalc(metric)
                state.started = true
            end
            if reset and state.done then
                state.main = number(tab.mainOutput.TotalDPS)
                state.full = number(tab.mainOutput.FullDPS)
                state.snapshot = snapshot(tab)
            end
            local encoded = encode(state)
            state.snapshot = nil
            return result:sub(1, -2) .. ',"benchmark":' .. encoded .. '}'
        end
    end

    function TreeTabClass:Draw(...)
        if not installed and getRuntimeProfile then
            install(self.build.calcsTab)
            installed = true
        end
        return draw(self, ...)
    end
end
