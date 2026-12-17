<#
.SYNOPSIS
NETPULSE AI Documented Windows PowerShell Helper Functions.
Never invokes undocumented registry hacks or blanket TCP resets.
#>

function Get-NetPulseAdapterHealth {
    [CmdletBinding()]
    param()
    Get-NetAdapter | Select-Object Name, InterfaceDescription, Status, LinkSpeed, MacAddress | ConvertTo-Json -Compress
}

function Get-NetPulsePowerConfig {
    [CmdletBinding()]
    param()
    Get-NetAdapterPowerManagement | Select-Object Name, AllowComputerToTurnOffDevice | ConvertTo-Json -Compress
}

function Get-NetPulseQosPolicies {
    [CmdletBinding()]
    param()
    Get-NetQosPolicy | Select-Object Name, DSCPAction, AppPathNameMatchCondition | ConvertTo-Json -Compress
}
