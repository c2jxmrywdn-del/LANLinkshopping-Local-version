package com.lanlink.shopping.module.techservice.controller;

import com.lanlink.shopping.common.R;
import com.lanlink.shopping.module.techservice.service.SupplierDirectoryService;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;

/**
 * 公开服务商目录：匿名只读，仅返回已审核且未关闭商户的服务画像与履约评分。
 *
 * <p>字段白名单由 {@link SupplierDirectoryService} 显式投影，不返回任何联系方式/PII。
 */
@RestController
@RequestMapping("/public/suppliers")
public class PublicSupplierController {

    private final SupplierDirectoryService suppliers;

    public PublicSupplierController(SupplierDirectoryService suppliers) {
        this.suppliers = suppliers;
    }

    @GetMapping
    public R<List<Map<String, Object>>> list() {
        return R.ok(suppliers.publicList());
    }
}
